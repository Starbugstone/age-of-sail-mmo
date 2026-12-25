<?php

declare(strict_types=1);

namespace App\Calling;

use App\Market\MarketRules;
use App\Market\RegionalEvents;
use App\World\SharedData;
use App\World\WorldMap;

/**
 * The papers on a port's board (docs/commissions.md#offers): a pure function of the seed, the port
 * and the time, so nothing is stored, polled or drawn twice. Mirrors
 * frontend/apps/ocean-lab/src/atlas/calling/boards.ts; both pin shared/data/captain/callings/parity.json.
 *
 * @phpstan-import-type Offer from TaskState
 */
final class Boards
{
    private const TICK_MS = 1_800_000;

    private readonly string $seed;

    /** A null seed is the public one: solo play, dev and test. */
    public function __construct(private readonly string $sharedDataDir, private readonly CallingRules $rules, private readonly MarketRules $market, private readonly WorldMap $world, string|int|null $seed = null)
    {
        $this->seed = 'work/'.($seed ?? 'public');
    }

    /**
     * The container's factory. Anyone can read the boards and search for the seed that draws them, so it is a
     * hash of the private seed of the market events, which it does not give away.
     */
    public static function fromEnv(string $sharedDataDir, CallingRules $rules, MarketRules $market, WorldMap $world, string $marketEventSeed, string $environment, bool $marketEvents): self
    {
        $seed = MarketRules::eventSeed($marketEventSeed, $environment, $marketEvents);

        return new self($sharedDataDir, $rules, $market, $world, null === $seed ? null : hash('sha256', 'boards/'.$seed));
    }

    /** @return list<Offer> */
    public function at(string $port, int $utcMs): array
    {
        /** @var array{nodes:list<string>,from:array<string,array<string,list<array{int,int}>>>} $sea */
        $sea = SharedData::json($this->sharedDataDir.'/captain/callings/seaways.json');
        $rows = $sea['from'][$port] ?? null;
        $ports = $this->world->settlements();
        if (null === $rows || ($ports[$port]['rank'] ?? \PHP_INT_MAX) > $this->rules->boardRank) {
            return [];
        }
        $draw = fn (string $salt, int $of): int => RegionalEvents::hash($this->seed.'/'.$port.'/'.$salt) % $of;
        $ticks = $this->rules->windowTicks;
        $phase = $draw('phase', $ticks);
        $window = (int) floor((intdiv($utcMs, self::TICK_MS) - $phase) / $ticks);
        $callings = array_column($this->rules->callings, 'id');
        $first = $draw((string) $window, \count($callings));
        $spans = array_values($this->rules->spans);
        $papers = [];
        foreach ($spans as $i => $slot) {
            $salt = $window.'/'.$slot['id'];
            // Where a coast has nothing at this distance, the next longer passage takes the place, then a shorter one.
            foreach ([...\array_slice($spans, $i), ...array_reverse(\array_slice($spans, 0, $i))] as $span) {
                foreach (array_keys($callings) as $c) {
                    $calling = $callings[($first + 2 * $i + $c) % \count($callings)];
                    if (isset($papers[$calling])) {
                        continue;
                    }
                    $own = array_values(array_filter(
                        $this->rules->works,
                        static fn (array $work): bool => $work['calling'] === $calling && \count($work['legs']) <= $slot['legs'],
                    ));
                    $turn = $draw($salt.'/work', \count($own));
                    foreach (array_keys($own) as $w) {
                        $work = $own[($turn + $w) % \count($own)];
                        $sells = \in_array('sell', $work['legs'], true);
                        $wantsNear = \in_array('near', [...$work['legs'], ...array_column($work['ends'], 'to')], true);
                        $nearOf = static fn (string $there): array => array_values(array_filter($sea['from'][$there]['near'] ?? [], static fn (array $n): bool => $sea['nodes'][$n[0]] !== $port));
                        $fits = array_values(array_filter($rows[$span['id']] ?? [], function (array $target) use ($sea, $ports, $papers, $port, $work, $sells, $wantsNear, $nearOf): bool {
                            $there = $sea['nodes'][$target[0]];
                            $rank = $ports[$there]['rank'] ?? 0;

                            return ('port' === $work['there'] ? $rank > 0 : $rank <= 1)
                                && !\in_array($there, array_column($papers, 'there'), true)
                                && (!$wantsNear || [] !== $nearOf($there))
                                && (!$sells || [] !== $this->goods($port, $there));
                        }));
                        if ([] === $fits) {
                            continue;
                        }
                        [$node, $km] = $fits[$draw($salt.'/there', \count($fits))];
                        $there = $sea['nodes'][$node];
                        $near = $wantsNear ? $nearOf($there)[$draw($salt.'/near', \count($nearOf($there)))] : null;
                        $goods = $sells ? $this->goods($port, $there) : [];
                        $papers[$calling] = [
                            'key' => $port.'/'.$window.'/'.$slot['id'], 'work' => $work['id'], 'span' => $span['id'],
                            'home' => $port, 'there' => $there, 'near' => null === $near ? null : $sea['nodes'][$near[0]],
                            'good' => $sells ? $goods[$draw($salt.'/good', \count($goods))] : null,
                            'km' => $km, 'nearKm' => $near[1] ?? 0, 'until' => ($phase + ($window + 1) * $ticks) * self::TICK_MS,
                        ];
                        continue 4;
                    }
                }
            }
        }

        return array_values($papers);
    }

    /**
     * What `$home` makes that `$there` lists and does not make itself. Luxuries stay out: too dear for a first purse.
     *
     * @return list<string>
     */
    private function goods(string $home, string $there): array
    {
        [$from, $to] = [$this->market->trade($home), $this->market->trade($there)];
        $listed = [...$to['staples'], ...$to['wants']];

        return array_values(array_filter([$from['export'], ...$from['makes']], fn (string $id): bool => $id !== $to['export'] && \in_array($id, $listed, true) && !$this->market->luxury($id)));
    }
}
