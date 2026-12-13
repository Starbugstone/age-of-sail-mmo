<?php

declare(strict_types=1);

namespace App\Weather;

final class RefreshResult
{
    public const PUBLISHED = 'published';
    public const DISABLED = 'disabled';
    public const FRESH = 'fresh';
    public const BUSY = 'busy';

    /** @param list<string> $errors */
    public function __construct(
        public readonly string $outcome,
        public readonly ?int $revision = null,
        public readonly int $fresh = 0,
        public readonly int $stale = 0,
        public readonly int $fallback = 0,
        public readonly array $errors = [],
    ) {
    }

    public function summary(): string
    {
        return match ($this->outcome) {
            self::PUBLISHED => \sprintf('published revision %d (%d fresh, %d stale, %d fallback)', $this->revision, $this->fresh, $this->stale, $this->fallback),
            self::DISABLED => 'disabled (WEATHER_PROVIDER=none)',
            self::FRESH => 'skipped, the last refresh is recent',
            default => 'skipped, another refresh is running',
        };
    }
}
