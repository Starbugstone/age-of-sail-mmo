<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Component\Validator\Constraints as Assert;

/**
 * Body of POST /api/v1/movement/voyage (docs/api.md#voyage). Waypoints only: the server takes
 * the start pose, times and speeds from its own state. The service checks the waypoint shape.
 */
final class VoyageRequest
{
    /** @param list<mixed> $waypoints */
    public function __construct(
        #[Assert\Range(min: 1, max: 2000000000)]
        public int $epoch = 0,
        /** Idempotency key: 16 to 64 of A-Z a-z 0-9 _ - (a UUID fits). */
        #[Assert\NotBlank]
        #[Assert\Regex('/^[A-Za-z0-9_-]{16,64}$/D')]
        public string $commandId = '',
        public array $waypoints = [],
        #[Assert\Choice(choices: ['full', 'reefed'])]
        public string $sails = 'full',
        /** True cancels the voyage; waypoints and sails are then ignored. */
        public bool $cancel = false,
    ) {
    }
}
