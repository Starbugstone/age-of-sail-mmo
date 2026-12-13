<?php

declare(strict_types=1);

namespace App\Presence;

final class PresenceResult
{
    public const STORED = 'stored';
    public const THROTTLED = 'throttled';
    public const REJECTED_JUMP = 'rejected_jump';

    public function __construct(
        public readonly string $outcome,
        public readonly int $serverTimeMs,
        public readonly int $leaseUntilMs,
        public readonly int $nextPollMs,
    ) {
    }
}
