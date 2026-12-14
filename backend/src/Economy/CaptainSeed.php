<?php

declare(strict_types=1);

namespace App\Economy;

/** First values of a captain row inserted by the runner before the creation command runs. */
final class CaptainSeed
{
    /** @param array<string, string|bool> $look */
    public function __construct(
        public readonly array $look,
        public readonly string $activeHull,
    ) {
    }
}
