<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Component\Validator\Constraints as Assert;

/** Body of POST /api/v1/movement/join. */
final class JoinRequest
{
    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Length(max: 64)]
        #[Assert\Regex('/^(sea|port):[a-z0-9-]{1,58}$/')]
        public string $sceneId = '',
        #[Assert\NotBlank]
        #[Assert\Regex('/^[a-z0-9-]{1,64}$/')]
        public string $hullId = '',
        /** Tab identity, reused for every join of that tab (docs/movement-sync.md#join). */
        #[Assert\Regex('/^[A-Za-z0-9_-]{8,64}$/')]
        public ?string $joinId = null,
        /** Only on an automatic re-join: the epoch the tab last held. */
        #[Assert\Positive]
        public ?int $resumeEpoch = null,
    ) {
    }
}
