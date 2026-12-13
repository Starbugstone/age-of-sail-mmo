<?php

declare(strict_types=1);

namespace App\Economy\Rules;

final readonly class Commodity
{
    public function __construct(
        public string $id,
        public string $name,
        public string $unit,
        public string $unitPlural,
        public int $unitMassKg,
        public int $stackLimit,
    ) {
    }

    public function units(int $count): string
    {
        return $count.' '.(1 === $count ? $this->unit : $this->unitPlural);
    }
}
