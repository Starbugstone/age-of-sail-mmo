<?php

declare(strict_types=1);

namespace App\Command;

use App\Economy\LedgerAudit;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

/**
 * Read-only ledger audit for a daily cron entry: walks captains in batches and prints every
 * invariant breach. Exit code 1 when anything is wrong.
 */
#[AsCommand(name: 'app:economy:audit', description: 'Check captain balances against the ledger')]
final class EconomyAuditCommand
{
    public function __construct(private readonly LedgerAudit $audit)
    {
    }

    public function __invoke(SymfonyStyle $io, #[Option('Captains per batch')] int $batch = LedgerAudit::BATCH): int
    {
        $batch = max(1, min($batch, 5000));
        $captains = 0;
        $problems = 0;
        foreach ($this->audit->batches($batch) as [$from, $to]) {
            foreach ($this->audit->check($from, $to) as $problem) {
                $io->writeln($problem);
                ++$problems;
            }
            $captains = $to;
        }
        foreach ($this->audit->crises() as $problem) {
            $io->writeln($problem);
            ++$problems;
        }
        $io->writeln(\sprintf('Checked captains up to id %d: %d problem(s).', $captains, $problems));

        return 0 === $problems ? Command::SUCCESS : Command::FAILURE;
    }
}
