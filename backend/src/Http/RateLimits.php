<?php

declare(strict_types=1);

namespace App\Http;

use App\Duel\DuelStore;
use App\Kraken\EncounterStore;
use App\Kraken\Schedule;
use App\Movement\Actor;
use Psr\Clock\ClockInterface;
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
        #[Target('session_read.limiter')] private readonly RateLimiterFactoryInterface $sessionRead,
        #[Target('movement_intent.limiter')] private readonly RateLimiterFactoryInterface $movementIntent,
        private readonly EncounterStore $encounters,
        private readonly DuelStore $duels,
        private readonly Schedule $schedule,
        private readonly ClockInterface $clock,
        #[Target('encounter_sync.limiter')] private readonly RateLimiterFactoryInterface $encounterSync,
        #[Target('movement_sync.limiter')] private readonly RateLimiterFactoryInterface $movementSync,
        #[Target('guest_movement_intent.limiter')] private readonly RateLimiterFactoryInterface $guestMovementIntent,
        #[Target('guest_movement_sync.limiter')] private readonly RateLimiterFactoryInterface $guestMovementSync,
        #[Target('guest_session.limiter')] private readonly RateLimiterFactoryInterface $guestSession,
        #[Target('market_moves.limiter')] private readonly RateLimiterFactoryInterface $marketMoves,
        #[Target('port_arrivals.limiter')] private readonly RateLimiterFactoryInterface $portArrivals,
        #[Target('chart_pins.limiter')] private readonly RateLimiterFactoryInterface $chartPins,
        #[Target('captain_log.limiter')] private readonly RateLimiterFactoryInterface $captainLog,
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

    /** Look and guide changes. */
    public function captainWrite(int $userId): void
    {
        self::consume($this->captainWrite, 'user:'.$userId);
    }

    public function soundWrite(int $userId): void
    {
        self::consume($this->captainWrite, 'sound:'.$userId);
    }

    public function captainCreate(int $userId): void
    {
        self::consume($this->captainCreate, 'user:'.$userId);
    }

    /** Expected arrivals board: the chart reads it once per tick. */
    public function portArrivals(int $userId): void
    {
        self::consume($this->portArrivals, 'user:'.$userId);
    }

    public function sessionRead(?int $userId, ?string $ip): void
    {
        self::consume($this->sessionRead, null !== $userId ? 'user:'.$userId : 'ip:'.($ip ?? 'none'));
    }

    /** Guests have their own, lower bucket. */
    public function movementIntent(Actor $actor): void
    {
        self::consume($actor->isGuest() ? $this->guestMovementIntent : $this->movementIntent, $actor->limiterKey());
    }

    /** Sync, join and leave. Guests have their own, lower bucket. */
    public function movementSync(Actor $actor, bool $poll = false): void
    {
        if ($poll && $actor->captainId) {
            $now = (int) $this->clock->now()->format('Uv');
            $area = $this->schedule->visible($now);
            $window = $area && $now >= $area['startsMs'];
            // Idle sailing does not need another SQL query. Reserve a couple of
            // regular tokens for a rejoin and bound the admission lookup itself.
            $low = $this->movementSync->create($actor->limiterKey())->consume(0)->getRemainingTokens() <= 2;
            if ($window || $low) {
                self::consume($this->encounterSync, $actor->limiterKey());
                if (($window && $this->encounters->allowsFastPoll($actor->captainId))
                    || ($low && $this->duels->allowsFastPoll($actor->captainId, $now))) {
                    return;
                }
            }
        }
        self::consume($actor->isGuest() ? $this->guestMovementSync : $this->movementSync, $actor->limiterKey());
    }

    /** Market moves feed reads, watched goods and the seen mark. */
    public function marketMoves(int $userId): void
    {
        self::consume($this->marketMoves, 'user:'.$userId);
    }

    /** Adding, changing and removing chart pins. */
    public function chartPins(int $userId): void
    {
        self::consume($this->chartPins, 'user:'.$userId);
    }

    /** Bringing the captain's log up to date. */
    public function captainLog(int $userId): void
    {
        self::consume($this->captainLog, 'user:'.$userId);
    }

    /** New guest sessions per client address. */
    public function guestSession(?string $ip): void
    {
        self::consume($this->guestSession, 'ip:'.($ip ?? 'none'));
    }

    private static function consume(RateLimiterFactoryInterface $factory, string $key): void
    {
        $limit = $factory->create($key)->consume();
        if (!$limit->isAccepted()) {
            throw new TooManyRequestsHttpException($limit->getRetryAfter()->getTimestamp() - time());
        }
    }
}
