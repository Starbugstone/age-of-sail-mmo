<?php

declare(strict_types=1);

namespace App\Economy\Rules;

final readonly class Currency
{
    public function __construct(
        public string $id,
        public string $name,
        public string $minorName,
        public int $minorPerMajor,
    ) {
    }

    /** "300.00 silver" for a decimal currency, "3 silver 5 soldi" otherwise. */
    public function format(int $minor): string
    {
        $major = intdiv($minor, $this->minorPerMajor);
        $rest = $minor % $this->minorPerMajor;
        $digits = 0;
        for ($per = $this->minorPerMajor; $per > 1 && 0 === $per % 10; $per = intdiv($per, 10)) {
            ++$digits;
        }
        if (1 !== $per) {
            return \sprintf('%d %s %d %s', $major, $this->name, $rest, $this->minorName);
        }

        return $major.($digits > 0 ? '.'.str_pad((string) $rest, $digits, '0', \STR_PAD_LEFT) : '').' '.$this->name;
    }
}
