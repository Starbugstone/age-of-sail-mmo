<?php

declare(strict_types=1);

namespace App\Account;

use App\Entity\User;
use Symfony\Bridge\Twig\Mime\TemplatedEmail;
use Symfony\Component\Mailer\MailerInterface;
use Symfony\Component\Mime\Address;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;

/**
 * Sends account emails synchronously during the request. Shared hosting has no queue worker;
 * a send failure surfaces as an error and the user can ask for the email again.
 */
final class AccountMailer
{
    public function __construct(
        private readonly MailerInterface $mailer,
        private readonly UrlGeneratorInterface $urls,
        private readonly string $mailerFrom,
    ) {
    }

    public function sendVerification(User $user, string $token): void
    {
        $this->send($user, 'Confirm your email address', 'email/verify.html.twig', [
            'link' => $this->urls->generate('app_verify_email', ['token' => $token], UrlGeneratorInterface::ABSOLUTE_URL),
        ]);
    }

    public function sendPasswordReset(User $user, string $token): void
    {
        $this->send($user, 'Reset your password', 'email/reset.html.twig', [
            'link' => $this->urls->generate('app_reset_password', ['token' => $token], UrlGeneratorInterface::ABSOLUTE_URL),
        ]);
    }

    /** Someone tried to sign up with an address that already has an account. */
    public function sendAlreadyRegistered(User $user, string $resetToken): void
    {
        $this->send($user, 'You already have an account', 'email/already_registered.html.twig', [
            'loginLink' => $this->urls->generate('app_login', [], UrlGeneratorInterface::ABSOLUTE_URL),
            'resetLink' => $this->urls->generate('app_reset_password', ['token' => $resetToken], UrlGeneratorInterface::ABSOLUTE_URL),
        ]);
    }

    /** @param array<string, mixed> $context */
    private function send(User $user, string $subject, string $template, array $context): void
    {
        $this->mailer->send((new TemplatedEmail())
            ->from(Address::create($this->mailerFrom))
            ->to(new Address($user->getEmail(), $user->getDisplayName()))
            ->subject($subject)
            ->htmlTemplate($template)
            ->context(['captain' => $user->getDisplayName(), ...$context]));
    }
}
