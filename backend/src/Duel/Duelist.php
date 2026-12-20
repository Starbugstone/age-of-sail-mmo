<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\Json;
use App\Movement\Plan;

/** The movement owner copies an accepted plan under the duel lock. No peer lock on a poll. */
final class Duelist
{
    /** @param array<string,int> $reload */
    public function __construct(
        public string $name,
        public string $hullId,
        public int $refits,
        public int $pairs,
        public int $hull,
        public Plan $plan,
        public int $leaseMs,
        public int $revision = 1,
        public int $reserve = 0,
        public int $fired = 0,
        public int $hits = 0,
        public string $result = '',
        public array $reload = [],
        public ?int $shelterMs = null,
    ) {
    }

    /**
     * Survey once on a replacement course. The exponential speed response stays
     * between its initial and target speeds, so this sum bounds even a turning leg.
     * Zero certifies the whole course. Null means check exact event poses as well.
     */
    public function survey(Rules $rules, int $now): void
    {
        $speed = $this->plan->start->v;
        $reach = 0.0;
        foreach ($this->plan->legs as $leg) {
            $speed = max($speed, $leg->vt);
            $reach += $speed * $leg->s * $leg->ms / 1000;
        }
        if ($rules->waters->allowsWithin($this->plan->evaluate($now), $reach)) {
            $this->shelterMs = 0;

            return;
        }
        $this->shelterMs = null;
        $end = min($this->leaseMs, $this->plan->endMs);
        for ($at = $now;; $at = min($end, $at + $rules->duel['pollMs'])) {
            if (!$rules->waters->allows($this->plan->evaluate($at))) {
                $this->shelterMs = $at;

                return;
            }
            if ($at >= $end) {
                return;
            }
        }
    }

    /** @param array<string,mixed> $record */
    public static function restore(array $record): self
    {
        $record['plan'] = Plan::fromArray(Json::arr($record['plan']));

        return new self(...$record);
    }

    /** @return array<string,mixed> */
    public function record(): array
    {
        return ['plan' => $this->plan->toArray()] + get_object_vars($this);
    }
}
