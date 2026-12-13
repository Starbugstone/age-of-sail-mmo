<?php

declare(strict_types=1);

namespace App\Command;

use App\Weather\RefreshResult;
use App\Weather\WeatherRefresher;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

/**
 * Fetches current Mediterranean weather and publishes a new revision (docs/weather-service.md).
 * app:cron:run calls the same refresh every five minutes; this command is for a manual run.
 */
#[AsCommand(name: 'app:weather:refresh', description: 'Fetch regional weather and publish a new revision')]
final class WeatherRefreshCommand
{
    public function __construct(private readonly WeatherRefresher $refresher)
    {
    }

    public function __invoke(SymfonyStyle $io, #[Option(description: 'Refresh even if the last refresh is recent')] bool $force = false): int
    {
        $result = $this->refresher->refresh($force);
        $io->writeln('Weather: '.$result->summary().'.');
        foreach (\array_slice($result->errors, 0, 10) as $error) {
            $io->writeln('  '.$error);
        }

        return RefreshResult::BUSY === $result->outcome ? Command::FAILURE : Command::SUCCESS;
    }
}
