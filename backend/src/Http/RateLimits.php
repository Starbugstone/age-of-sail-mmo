<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

/** Named limiters from config/packages/rate_limiter.yaml. */
final class RateLimits
{
    public function __construct(
        #[Target('registration.limiter')] private readonly RateLimiterFactoryInterface $registration,
        #[Target('account_email.limiter')] private readonly RateLimiterFactoryInterface $accountEmail,
        #[Target('presence_sync.limiter')] private readonly RateLimiterFactoryInterface $presenceSync,
        #[Target('password_change.limiter')] private readonly RateLimiterFactoryInterface $passwordChange,
        #[Target('captain_read.limiter')] private readonly RateLimiterFactoryInterface $captainRead,
        #[Target('captain_write.limiter')] private readonly RateLimiterFactoryInterface $captainWrite,
        #[Target('captain_create.limiter')] private readonly RateLimiterFactoryInterface $captainCreate,
        #[Target('economy_command.limiter')] private readonly RateLimiterFactoryInterface $economyCommand,
        #[Target('session_read.limiter')] private readonly RateLimiterFactoryInterface $sessionRead,
        #[Target('movement_intent.limiter')] private readonly RateLimiterFactoryInterface $movementIntent,
        #[Target('movement_sync.limiter')] private readonly RateLimiterFactoryInterface $movementSync,
    ) {
    }

    public function registration(?string $ip): void
    {
        self::consume($this->registration, 'ip:'.($ip ?? 'none'));
    }

    /** Verification and reset emails, per client address and per target address. */
    public function accountEmail(?string $ip, string $email): void
    {
        self::consume($this->accountEmail, 'ip:'.($ip ?? 'none'));
        self::consume($this->accountEmail, 'email:'.hash('sha256', mb_strtolower(trim($email))));
    }

    public function presenceSync(int $userId): void
    {
        self::consume($this->presenceSync, 'user:'.$userId);
    }

    /** Bounds guesses of the current password from a stolen session. */
    public function passwordChange(int $userId): void
    {
        self::consume($this->passwordChange, 'user:'.$userId);
    }

    public function captainRead(int $userId): void
    {
        self::consume($this->captainRead, 'user:'.$userId);
    }

    /** Look, guide and berth changes. */
    public function captainWrite(int $userId): void
    {
        self::consume($this->captainWrite, 'user:'.$userId);
    }

    public function captainCreate(int $userId): void
    {
        self::consume($this->captainCreate, 'user:'.$userId);
    }

    /** Trades, transfers and shipyard orders. */
    public function economyCommand(int $userId): void
    {
        self::consume($this->economyCommand, 'user:'.$userId);
    }

    public function sessionRead(?int $userId, ?string $ip): void
    {
        self::consume($this->sessionRead, null !== $userId ? 'user:'.$userId : 'ip:'.($ip ?? 'none'));
    }

    public function movementIntent(int $userId): void
    {
        self::consume($this->movementIntent, 'user:'.$userId);
    }

    /** Sync, join and leave. */
    public function movementSync(int $userId): void
    {
        self::consume($this->movementSync, 'user:'.$userId);
    }

    private static function consume(RateLimiterFactoryInterface $factory, string $key): void
    {
        $limit = $factory->create($key)->consume();
        if (!$limit->isAccepted()) {
            throw new TooManyRequestsHttpException($limit->getRetryAfter()->getTimestamp() - time());
        }
    }
}
