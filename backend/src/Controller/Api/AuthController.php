<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Account\AccountService;
use App\Account\EmailInput;
use App\Account\PasswordInput;
use App\Account\RegistrationInput;
use App\Entity\User;
use App\Http\AccountView;
use App\Http\ApiError;
use App\Http\RateLimits;
use App\Settings\GameSettings;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;

/** Account endpoints for the game client. See docs/api.md#accounts. */
#[Route('/api/v1/auth')]
final class AuthController extends AbstractController
{
    private const ACCEPTED = 'If the address can receive it, an email is on its way.';

    public function __construct(
        private readonly AccountService $accounts,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('/register', name: 'api_register', methods: ['POST'])]
    public function register(#[MapRequestPayload] RegistrationInput $input, Request $request): JsonResponse
    {
        $this->limits->registration($request->getClientIp());
        $this->accounts->register($input);

        return new JsonResponse(['status' => 'verification_sent', 'message' => 'Check your inbox to confirm your email address, then sign in.'], Response::HTTP_ACCEPTED);
    }

    /**
     * Whether this browser is signed in, always 200, so the game can boot without a 401 in the
     * console. A suspended account or an ended session reads as signed out. Read-only.
     * guestPlay tells the game whether a visitor without an account may play as a guest.
     */
    #[Route('/session', name: 'api_session', methods: ['GET'])]
    public function session(Security $security, Request $request, GameSettings $settings): JsonResponse
    {
        $user = $security->getUser();
        $user = $user instanceof User ? $user : null;
        $this->limits->sessionRead($user?->getId(), $request->getClientIp());
        $guestPlay = $settings->guestPlayEnabled();
        if (null === $user) {
            return new JsonResponse(['authenticated' => false, 'guestPlay' => $guestPlay]);
        }

        return new JsonResponse(['authenticated' => true, 'user' => AccountView::of($user), 'guestPlay' => $guestPlay]);
    }

    /** The json_login authenticator answers this route; the action only runs for a malformed request. */
    #[Route('/login', name: 'api_login', methods: ['POST'])]
    public function login(): JsonResponse
    {
        return ApiError::response('invalid_request', 'Send {"email": "...", "password": "..."} as JSON.', Response::HTTP_BAD_REQUEST);
    }

    #[Route('/logout', name: 'api_logout', methods: ['POST'])]
    public function logout(Security $security): Response
    {
        if (null !== $security->getUser()) {
            // ApiRequestGuard already rejected cross-site requests.
            $security->logout(false);
        }

        return new Response(null, Response::HTTP_NO_CONTENT);
    }

    #[Route('/verification/resend', name: 'api_resend_verification', methods: ['POST'])]
    public function resendVerification(#[MapRequestPayload] EmailInput $input, Request $request): JsonResponse
    {
        $this->limits->accountEmail($request->getClientIp(), $input->email);
        $this->accounts->resendVerification($input->email);

        return new JsonResponse(['status' => 'accepted', 'message' => self::ACCEPTED], Response::HTTP_ACCEPTED);
    }

    #[Route('/password-reset', name: 'api_password_reset_request', methods: ['POST'])]
    public function requestPasswordReset(#[MapRequestPayload] EmailInput $input, Request $request): JsonResponse
    {
        $this->limits->accountEmail($request->getClientIp(), $input->email);
        $this->accounts->requestPasswordReset($input->email);

        return new JsonResponse(['status' => 'accepted', 'message' => self::ACCEPTED], Response::HTTP_ACCEPTED);
    }

    #[Route('/password-reset/confirm', name: 'api_password_reset_confirm', methods: ['POST'])]
    public function confirmPasswordReset(#[MapRequestPayload] PasswordInput $input): JsonResponse
    {
        $this->accounts->resetPassword($input);

        return new JsonResponse(['status' => 'password_changed', 'message' => 'Password changed. Sign in with the new password.']);
    }
}
