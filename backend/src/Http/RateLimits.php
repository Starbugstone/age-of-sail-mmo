<?php

declare(strict_types=1);

namespace App\Http;

use App\Duel\DuelStore;
use App\Kraken\EncounterStore;
use App\Kraken\Schedule;
use App\Movement\Actor;
use Psr\Clock\ClockInterface;
use Psr\Container\ContainerInterface;
use Symfony\Component\DependencyInjection\Attribute\AutowireLocator;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

/** Named limiters from config/packages/rate_limiter.yaml. */
final class RateLimits
{
    /** @param ContainerInterface $limiters built one at a time: a request consults one or two of them */
    public function __construct(
        #[AutowireLocator('rate_limiter', indexAttribute: 'name')]
        private readonly ContainerInterface $limiters,
        private readonly EncounterStore $encounters,
        private readonly DuelStore $duels,
        private readonly Schedule $schedule,
        private readonly ClockInterface $clock,
    ) {
    }

    public function registration(?string $ip): void
    {
        $this->consume('registration', 'ip:'.($ip ?? 'none'));
    }

    /** Verification and reset emails, per client address and per target address. */
    public function accountEmail(?string $ip, string $email): void
    {
        $this->consume('account_email', 'ip:'.($ip ?? 'none'));
        $this->consume('account_email', 'email:'.hash('sha256', mb_strtolower(trim($email))));
    }

    public function presenceSync(int $userId): void
    {
        $this->consume('presence_sync', 'user:'.$userId);
    }

    /** Bounds guesses of the current password from a stolen session. */
    public function passwordChange(int $userId): void
    {
        $this->consume('password_change', 'user:'.$userId);
    }

    public function captainRead(int $userId): void
    {
        $this->consume('captain_read', 'user:'.$userId);
    }

    /** Look and guide changes. */
    public function captainWrite(int $userId): void
    {
        $this->consume('captain_write', 'user:'.$userId);
    }

    public function soundWrite(int $userId): void
    {
        $this->consume('captain_write', 'sound:'.$userId);
    }

    public function captainCreate(int $userId): void
    {
        $this->consume('captain_create', 'user:'.$userId);
    }

    /** Expected arrivals board: the chart reads it once per tick. */
    public function portArrivals(int $userId): void
    {
        $this->consume('port_arrivals', 'user:'.$userId);
    }

    public function sessionRead(?int $userId, ?string $ip): void
    {
        $this->consume('session_read', null !== $userId ? 'user:'.$userId : 'ip:'.($ip ?? 'none'));
    }

    /** Guests have their own, lower bucket. */
    public function movementIntent(Actor $actor): void
    {
        $this->consume($actor->isGuest() ? 'guest_movement_intent' : 'movement_intent', $actor->limiterKey());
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
            $low = $this->limiter('movement_sync')->create($actor->limiterKey())->consume(0)->getRemainingTokens() <= 2;
            if ($window || $low) {
                $this->consume('encounter_sync', $actor->limiterKey());
                if (($window && $this->encounters->allowsFastPoll($actor->captainId))
                    || ($low && $this->duels->allowsFastPoll($actor->captainId, $now))) {
                    return;
                }
            }
        }
        $this->consume($actor->isGuest() ? 'guest_movement_sync' : 'movement_sync', $actor->limiterKey());
    }

    /** Market moves feed reads, watched goods and the seen mark. */
    public function marketMoves(int $userId): void
    {
        $this->consume('market_moves', 'user:'.$userId);
    }

    /** Adding, changing and removing chart pins. */
    public function chartPins(int $userId): void
    {
        $this->consume('chart_pins', 'user:'.$userId);
    }

    /** Choices, finds and ornaments. */
    public function story(int $userId): void
    {
        $this->consume('story', 'user:'.$userId);
    }

    /** Bringing the captain's log up to date. */
    public function captainLog(int $userId): void
    {
        $this->consume('captain_log', 'user:'.$userId);
    }

    /** New guest sessions per client address. */
    public function guestSession(?string $ip): void
    {
        $this->consume('guest_session', 'ip:'.($ip ?? 'none'));
    }

    private function limiter(string $name): RateLimiterFactoryInterface
    {
        /** @var RateLimiterFactoryInterface */
        return $this->limiters->get($name);
    }

    private function consume(string $name, string $key): void
    {
        $limit = $this->limiter($name)->create($key)->consume();
        if (!$limit->isAccepted()) {
            throw new TooManyRequestsHttpException($limit->getRetryAfter()->getTimestamp() - time());
        }
    }
}
