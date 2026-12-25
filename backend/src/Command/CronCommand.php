<?php

declare(strict_types=1);

namespace App\Command;

use App\Admin\Stats;
use App\Duel\DuelStore;
use App\Guest\GuestSession;
use App\Kraken\Orders;
use App\Market\MarketBook;
use App\Market\MarketHistory;
use App\Market\MarketIndex;
use App\Market\MarketMoves;
use App\Movement\MovementStore;
use App\Presence\PresenceService;
use App\Presence\PresenceStore;
use App\Repository\AuditEventRepository;
use App\Repository\EmailTokenRepository;
use App\Settings\GameSettings;
use App\Weather\WeatherRefresher;
use App\Weather\WeatherStore;
use Psr\Clock\ClockInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Lock\LockFactory;

/**
 * Bounded housekeeping for a host cron entry (every 5 minutes suggested). Each step is an
 * indexed DELETE or a single INSERT; a lock skips the run if the previous one is still going.
 * Expired presence never needs this to be correct: every read filters on the lease. Guest ships
 * nobody can come back to (all of them while guest play is closed) are deleted: guests keep nothing.
 * The weather refresh runs at most every five minutes and is bounded by its own time budget.
 * The market index and the trade-lead destinations are built once per half-hour tick from one
 * survey (one read of port_stock) and cached.
 * Market moves older than MarketMoves::KEEP_DAYS are deleted in bounded batches. Regional market
 * events that started in the last day get their feed entry, once each (MarketMoves::recordEvents).
 * The market history writes one sample per tick: only lines whose public price moved or that traded.
 */
#[AsCommand(name: 'app:cron:run', description: 'Record an online sample, delete expired rows and refresh weather caches and publish half-hourly')]
final class CronCommand
{
    public function __construct(
        private readonly LockFactory $locks,
        private readonly Stats $stats,
        private readonly PresenceStore $presence,
        private readonly AuditEventRepository $audit,
        private readonly EmailTokenRepository $tokens,
        private readonly ClockInterface $clock,
        private readonly int $auditRetentionDays,
        private readonly WeatherRefresher $weather,
        private readonly WeatherStore $weatherStore,
        #[Autowire('%app.weather.retention_days%')]
        private readonly int $weatherRetentionDays,
        private readonly MovementStore $movement,
        private readonly GameSettings $guestPlay,
        private readonly MarketIndex $markets,
        private readonly MarketBook $book,
        private readonly MarketMoves $moves,
        private readonly MarketHistory $history,
        private readonly Orders $kraken,
        private readonly DuelStore $duels,
    ) {
    }

    public function __invoke(SymfonyStyle $io): int
    {
        $lock = $this->locks->createLock('app-cron', 240);
        if (!$lock->acquire()) {
            $io->writeln('Previous run still active; skipping.');

            return Command::SUCCESS;
        }
        try {
            $now = $this->clock->now();
            $this->stats->recordOnlineSample();
            $retention = $now->sub(new \DateInterval('P'.$this->auditRetentionDays.'D'));
            $counts = [
                'presence' => $this->presence->deleteExpiredBefore(PresenceService::ms($now) - 86_400_000),
                'audit' => $this->audit->deleteOlderThan($retention),
                'samples' => $this->stats->deleteSamplesBefore($retention),
                'tokens' => $this->tokens->deleteExpired($now),
                'weather' => $this->weatherStore->deleteBefore(PresenceService::ms($now) - $this->weatherRetentionDays * 86_400_000),
                'guests' => $this->movement->purgeGuests(
                    $this->guestPlay->guestPlayEnabled() ? PresenceService::ms($now) - GuestSession::RETURN_MS : null,
                    PresenceService::ms($now) - GuestSession::REMOVED_KEEP_MS,
                ),
                'encounters' => $this->kraken->cleanup(PresenceService::ms($now)),
                'duels' => $this->duels->cleanup(PresenceService::ms($now)),
                'marketMoves' => $this->moves->prune($now),
                'stockChanges' => $this->book->pruneStockChanges($now),
            ];
            $io->writeln(\sprintf('%s UTC: deleted %s.', $now->format('Y-m-d H:i:s'), json_encode($counts, \JSON_THROW_ON_ERROR)));
            $io->writeln('Weather: '.$this->weather->refresh()->summary().'.');
            $io->writeln(\sprintf('Market events: %d new.', $this->moves->recordEvents($now)));
            // Build this half-hour's map-wide price index and trade-lead destinations (one survey) so no player request has to.
            $io->writeln(\sprintf('Market index: %d goods.', \count($this->markets->snapshot()['goods'])));
            $sample = $this->history->record();
            $io->writeln(null === $sample ? 'Market history: this tick is already recorded.' : \sprintf(
                'Market history: tick %d, %d lines sampled, %d rows written, %d pruned in %d ms.',
                $sample['tick'], $sample['lines'], $sample['written'], $sample['pruned'], $sample['ms'],
            ));
        } finally {
            $lock->release();
        }

        return Command::SUCCESS;
    }
}
