<?php

declare(strict_types=1);

namespace App\Command;

use App\Admin\Stats;
use App\Presence\PresenceService;
use App\Presence\PresenceStore;
use App\Repository\AuditEventRepository;
use App\Repository\EmailTokenRepository;
use Psr\Clock\ClockInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\Lock\LockFactory;

/**
 * Bounded housekeeping for a host cron entry (every 5 minutes suggested). Each step is an
 * indexed DELETE or a single INSERT; a lock skips the run if the previous one is still going.
 * Expired presence never needs this to be correct: every read filters on the lease.
 */
#[AsCommand(name: 'app:cron:run', description: 'Record an online sample and delete expired rows')]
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
            ];
            $io->writeln(\sprintf('%s UTC: deleted %s.', $now->format('Y-m-d H:i:s'), json_encode($counts, \JSON_THROW_ON_ERROR)));
        } finally {
            $lock->release();
        }

        return Command::SUCCESS;
    }
}
