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
        public mixed $stopAt = null,
    ) {
    }

    public function intent(): Intent
    {
        $stop = null;
        if (null !== $this->stopAt) {
            $point = $this->stopAt;
            if (!\is_array($point) || 2 !== \count($point) || !self::coordinate($point['x'] ?? null) || !self::coordinate($point['z'] ?? null)) {
                throw MovementException::invalid(['stopAt' => 'Expected a destination in world metres.']);
            }
            $stop = ['x' => (float) $point['x'], 'z' => (float) $point['z']];
        }

        return new Intent($this->seq, $this->headingDeg, $this->sails, $this->rowing, $stop);
    }

    private static function coordinate(mixed $value): bool
    {
        return (\is_int($value) || \is_float($value)) && abs($value) <= 5000000;
    }
}
