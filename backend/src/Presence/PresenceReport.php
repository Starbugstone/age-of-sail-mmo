<?php

declare(strict_types=1);

namespace App\Presence;

use Symfony\Component\Validator\Constraints as Assert;

/**
 * Body of POST /api/v1/presence/sync. Coordinates are world metres for a sea scene and town
 * metres for a port scene.
 */
final class PresenceReport
{
    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Length(max: 64)]
        #[Assert\Regex('/^(sea|port):[a-z0-9-]{1,58}$/')]
        public string $sceneId = '',
        #[Assert\Range(min: -2000000, max: 2000000)]
        public float $x = 0.0,
        #[Assert\Range(min: -2000000, max: 2000000)]
        public float $z = 0.0,
        #[Assert\Range(min: -360, max: 720)]
        public float $headingDeg = 0.0,
        #[Assert\Range(min: 0, max: 100)]
        public ?float $speedKn = null,
    ) {
    }
}
