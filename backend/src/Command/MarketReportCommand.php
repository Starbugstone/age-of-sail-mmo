<?php

declare(strict_types=1);

namespace App\Command;

use App\Market\MarketActivity;
use Symfony\Component\Console\Attribute\Argument;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'app:market:report', description: 'Report one timed market playtest')]
final class MarketReportCommand
{
    public function __construct(private readonly MarketActivity $activity)
    {
    }

    public function __invoke(SymfonyStyle $io, #[Argument] int $account, #[Argument('Unix seconds')] int $start, #[Option] int $minutes = 45): int
    {
        if ($account < 1 || $start < 1 || $minutes < 1 || $minutes > 180) {
            $io->error('Supply a positive account and start time, and 1 to 180 minutes.');

            return Command::INVALID;
        }
        $io->writeln(json_encode($this->activity->report($account, $start, $minutes), JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT));

        return Command::SUCCESS;
    }
}
