<?php

declare(strict_types=1);

namespace App\Controller\Web;

use App\Account\AccountException;
use App\Account\AccountService;
use App\Account\PasswordInput;
use App\Account\RegistrationInput;
use App\Entity\User;
use App\Http\RateLimits;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Validator\Validator\ValidatorInterface;

/**
 * Account pages for people using a browser: sign-up, the links in account emails and the
 * account summary. They call the same AccountService as the JSON API.
 */
final class AccountController extends AbstractController
{
    public function __construct(
        private readonly AccountService $accounts,
        private readonly ValidatorInterface $validator,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('/register', name: 'app_register', methods: ['GET', 'POST'])]
    public function register(Request $request): Response
    {
        $input = new RegistrationInput();
        $errors = [];
        if ($request->isMethod('POST')) {
            $this->requireCsrf($request, 'register');
            $input = new RegistrationInput(
                $request->getPayload()->getString('email'),
                $request->getPayload()->getString('displayName'),
                $request->getPayload()->getString('password'),
            );
            $errors = $this->violations($input);
            if ([] === $errors) {
                try {
                    $this->limits->registration($request->getClientIp());
                    $this->accounts->register($input);

                    return $this->render('account/check_inbox.html.twig', ['email' => $input->email]);
                } catch (AccountException $e) {
                    $errors['displayName'] = $e->getMessage();
                } catch (TooManyRequestsHttpException) {
                    $errors['form'] = 'Too many sign-ups from this connection. Try again later.';
                }
            }
        }

        return $this->render('account/register.html.twig', ['input' => $input, 'errors' => $errors], new Response(status: [] === $errors ? 200 : 422));
    }

    #[Route('/account', name: 'app_account', methods: ['GET'])]
    public function account(#[CurrentUser] User $user): Response
    {
        return $this->render('account/account.html.twig', ['user' => $user]);
    }

    /** GET shows a button; only the POST uses the token, so mail scanners that open links do not. */
    #[Route('/verify-email', name: 'app_verify_email', methods: ['GET', 'POST'])]
    public function verifyEmail(Request $request): Response
    {
        $token = $request->query->getString('token');
        if ($request->isMethod('POST')) {
            $this->requireCsrf($request, 'verify-email');
            try {
                $this->accounts->verifyEmail($request->getPayload()->getString('token'));

                return $this->render('account/message.html.twig', ['title' => 'Email confirmed', 'message' => 'Your address is confirmed. You can now sign in.', 'login' => true]);
            } catch (AccountException $e) {
                return $this->render('account/message.html.twig', ['title' => 'Link expired', 'message' => $e->getMessage(), 'resend' => true], new Response(status: 410));
            }
        }

        return $this->render('account/verify.html.twig', ['token' => $token]);
    }

    #[Route('/resend-verification', name: 'app_resend_verification', methods: ['GET', 'POST'])]
    public function resendVerification(Request $request): Response
    {
        if ($request->isMethod('POST')) {
            $this->requireCsrf($request, 'resend-verification');
            $email = $request->getPayload()->getString('email');
            try {
                $this->limits->accountEmail($request->getClientIp(), $email);
                $this->accounts->resendVerification($email);
            } catch (TooManyRequestsHttpException) {
                // Same answer: the limit must not reveal whether the address exists.
            }

            return $this->render('account/message.html.twig', ['title' => 'Check your inbox', 'message' => 'If that address has an unconfirmed account, a new link is on its way.']);
        }

        return $this->render('account/email_form.html.twig', ['title' => 'Send a new confirmation link', 'action' => 'app_resend_verification', 'csrf' => 'resend-verification', 'button' => 'Send link']);
    }

    #[Route('/forgot-password', name: 'app_forgot_password', methods: ['GET', 'POST'])]
    public function forgotPassword(Request $request): Response
    {
        if ($request->isMethod('POST')) {
            $this->requireCsrf($request, 'forgot-password');
            $email = $request->getPayload()->getString('email');
            try {
                $this->limits->accountEmail($request->getClientIp(), $email);
                $this->accounts->requestPasswordReset($email);
            } catch (TooManyRequestsHttpException) {
            }

            return $this->render('account/message.html.twig', ['title' => 'Check your inbox', 'message' => 'If that address has an account, a reset link is on its way. The link works for one hour.']);
        }

        return $this->render('account/email_form.html.twig', ['title' => 'Reset your password', 'action' => 'app_forgot_password', 'csrf' => 'forgot-password', 'button' => 'Send reset link']);
    }

    #[Route('/reset-password', name: 'app_reset_password', methods: ['GET', 'POST'])]
    public function resetPassword(Request $request): Response
    {
        $token = $request->isMethod('POST') ? $request->getPayload()->getString('token') : $request->query->getString('token');
        if (!$this->accounts->isResetTokenValid($token)) {
            return $this->render('account/message.html.twig', ['title' => 'Link expired', 'message' => AccountException::invalidToken()->getMessage(), 'forgot' => true], new Response(status: 410));
        }
        $errors = [];
        if ($request->isMethod('POST')) {
            $this->requireCsrf($request, 'reset-password');
            $input = new PasswordInput($token, $request->getPayload()->getString('password'));
            $errors = $this->violations($input);
            if ([] === $errors) {
                $this->accounts->resetPassword($input);

                return $this->render('account/message.html.twig', ['title' => 'Password changed', 'message' => 'Sign in with your new password. Other sessions were signed out.', 'login' => true]);
            }
        }

        return $this->render('account/reset.html.twig', ['token' => $token, 'errors' => $errors], new Response(status: [] === $errors ? 200 : 422));
    }

    private function requireCsrf(Request $request, string $id): void
    {
        if (!$this->isCsrfTokenValid($id, $request->getPayload()->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token. Reload the page and try again.');
        }
    }

    /** @return array<string, string> */
    private function violations(object $input): array
    {
        $errors = [];
        foreach ($this->validator->validate($input) as $violation) {
            $errors[$violation->getPropertyPath()] ??= (string) $violation->getMessage();
        }

        return $errors;
    }
}
