<?php

declare(strict_types=1);

namespace App\Movement;

/** UTC to sailing milliseconds. A missing forecast resumes ordinary speed without
 * losing the distance gained or lost. The inverse returns the first crossing of
 * a mark even if the ship then rides out a storm exactly on that mark.
 */
final class PassageClock
{
    public const VALID_MS = 7200000;

    /** @param list<int> $times
     * @param list<string> $frames packed progress and percentage for each carrier
     */
    public function __construct(private readonly array $times, private readonly array $frames, private readonly int $offset = 0)
    {
    }

    public static function advance(int $ms, int $rate): int
    {
        return intdiv(min($ms, self::VALID_MS) * $rate, 100) + max(0, $ms - self::VALID_MS);
    }

    public static function elapsed(int $distance, int $rate): int
    {
        $limit = self::advance(self::VALID_MS, $rate);
        if ($distance > $limit) {
            return self::VALID_MS + $distance - $limit;
        }

        return $rate ? intdiv(100 * $distance + $rate - 1, $rate) : 0;
    }

    private function progress(int $i): int
    {
        return (int) (unpack('J', $this->frames[$i], $this->offset)[1] ?? throw new \UnexpectedValueException('Missing carrier.'));
    }

    private function rate(int $i): int
    {
        return ord($this->frames[$i][$this->offset + 8]);
    }

    public function at(int $utc): int
    {
        $lo = 0;
        $hi = count($this->times);
        while ($lo < $hi) {
            $mid = ($lo + $hi) >> 1;
            if ($this->times[$mid] <= $utc) {
                $lo = $mid + 1;
            } else {
                $hi = $mid;
            }
        }
        $i = $lo - 1;

        return $i < 0 ? $utc : $this->progress($i) + self::advance($utc - $this->times[$i], $this->rate($i));
    }

    public function crossing(int $mark): int
    {
        $lo = 0;
        $hi = count($this->times);
        while ($lo < $hi) {
            $mid = ($lo + $hi) >> 1;
            if ($this->progress($mid) < $mark) {
                $lo = $mid + 1;
            } else {
                $hi = $mid;
            }
        }
        $i = $lo - 1;

        return $i < 0 ? $mark : $this->times[$i] + self::elapsed($mark - $this->progress($i), $this->rate($i));
    }
}
