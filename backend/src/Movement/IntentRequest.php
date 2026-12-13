<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Component\Validator\Constraints as Assert;

/** Body of POST /api/v1/movement/intent. No position, speed or time: the server owns those. */
final class IntentRequest
{
    public function __construct(
        #[Assert\Range(min: 1, max: 2000000000)]
        public int $epoch = 0,
        #[Assert\Range(min: 0, max: 2000000000)]
        public int $seq = -1,
        #[Assert\Range(min: 0, max: 360)]
        public float $headingDeg = -1.0,
        #[Assert\Choice(choices: Intent::SAILS)]
        public string $sails = '',
        public bool $rowing = false,
    ) {
    }

    public function intent(): Intent
    {
        return new Intent($this->seq, $this->headingDeg, $this->sails, $this->rowing);
    }
}
