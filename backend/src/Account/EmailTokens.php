<?php

declare(strict_types=1);

namespace App\Account;

use App\Entity\EmailToken;
use App\Entity\User;
use App\Repository\EmailTokenRepository;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;

/** Issues and redeems the single-use tokens behind verification and password-reset links. */
final class EmailTokens
{
    public const VERIFY_TTL = 'PT48H';
    public const RESET_TTL = 'PT1H';

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly EmailTokenRepository $tokens,
        private readonly ClockInterface $clock,
    ) {
    }

    /** Replaces any earlier token for the same purpose and returns the plain token for the link. */
    public function issue(User $user, string $purpose): string
    {
        $now = $this->clock->now();
        $this->tokens->deleteForUser($user, $purpose);
        $plain = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $ttl = EmailToken::PURPOSE_RESET === $purpose ? self::RESET_TTL : self::VERIFY_TTL;
        $this->em->persist(new EmailToken($user, $purpose, self::hash($plain), $now->add(new \DateInterval($ttl)), $now));
        $this->em->flush();

        return $plain;
    }

    /** Marks the token used and returns its account, or null for an unknown, used or expired token. */
    public function redeem(string $plain, string $purpose): ?User
    {
        $token = $this->tokens->findOneByHash(self::hash($plain));
        $now = $this->clock->now();
        if (null === $token || $token->getPurpose() !== $purpose || !$token->isUsable($now)) {
            return null;
        }
        $token->markUsed($now);

        return $token->getUser();
    }

    /** Checks a token without using it, so the reset form can show an error before asking for a password. */
    public function isValid(string $plain, string $purpose): bool
    {
        $token = $this->tokens->findOneByHash(self::hash($plain));

        return null !== $token && $token->getPurpose() === $purpose && $token->isUsable($this->clock->now());
    }

    private static function hash(string $plain): string
    {
        return hash('sha256', $plain);
    }
}
