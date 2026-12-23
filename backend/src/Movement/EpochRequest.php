<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Component\Validator\Constraints as Assert;

/** Body of POST /api/v1/movement/sync and /leave. */
final class EpochRequest
{
    public function __construct(
        #[Assert\Range(min: 1, max: 2000000000)]
        public int $epoch = 0,
        public mixed $town = null,
        /** The page's lookout sees something its log lacks: the server looks for itself. */
        public bool $look = false,
    ) {
    }
}
