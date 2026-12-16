<?php

declare(strict_types=1);

namespace App\Chart;

/** A chart pin the rules refuse (the chart is full), with a stable code. */
final class ChartPinRefusal extends \RuntimeException
{
    public function __construct(public readonly string $codeName, string $message)
    {
        parent::__construct($message);
    }
}
