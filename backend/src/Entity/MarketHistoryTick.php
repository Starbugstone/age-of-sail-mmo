<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One cron sample of the market history: its existence makes the tick idempotent, `cutoff` ends the
 * receipt window the next sample starts from, and the counts and duration are kept for tuning.
 * Written with DBAL (App\Market\MarketHistory); mapped for schema validation only.
 */
#[ORM\Entity(readOnly: true)]
#[ORM\Table(name: 'market_history_tick')]
class MarketHistoryTick
{
    #[ORM\Id]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $tick = 0;
    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $cutoff;
    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $recordedAt;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $linesWritten = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $rowsPruned = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $durationMs = 0;

    private function __construct()
    {
        $this->cutoff = $this->recordedAt = new \DateTimeImmutable('@0');
    }
}
