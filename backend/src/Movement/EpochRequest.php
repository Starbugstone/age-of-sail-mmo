<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Component\Validator\Constraints as Assert;

/** Body of the movement orders that carry only the epoch. The poll has its own SyncRequest. */
final class EpochRequest
{
    public function __construct(
        #[Assert\Range(min: 1, max: 2000000000)]
        public int $epoch = 0,
    ) {
    }
}
