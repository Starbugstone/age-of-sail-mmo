<?php

declare(strict_types=1);

namespace App\Crisis;

use App\Market\PortMarket;
use App\Story\StoryStore;
use Symfony\Contracts\Service\ResetInterface;

/**
 * The town in trouble as every captain meets it: its prices, the shared progress and one's own part
 * (docs/town-crises.md).
 *
 * @phpstan-import-type Crisis from Schedule
 * @phpstan-import-type Stage from Schedule
 * @phpstan-import-type Tally from CrisisStore
 * @phpstan-import-type Listing from PortMarket
 *
 * @phpstan-type Page array{v:string,id:int,kind:string,port:string,stage:Stage,untilMs:int,goal:int,got:int,fleets:int,yours:int,met?:true}
 * @phpstan-type News Page|array{v:'calm'}
 */
final class Crises implements ResetInterface
{
    /** The page of the log that keeps the thanks, and the choice in it (shared/data/captain/stories/quay.json). */
    public const THANKS = ['town-crisis', 'helped'];

    /** @var News|null */
    private ?array $news = null;
    /** @var array<int,Tally|null> */
    private array $known = [];

    public function __construct(private readonly Schedule $schedule, private readonly CrisisStore $store, private readonly StoryStore $stories)
    {
    }

    /**
     * One read for each crisis and request, and none before its outcome can matter. An order reads
     * the row it locks: its snapshot may be older than the wait for the stock.
     */
    private function met(int $cycle, bool $lock): ?int
    {
        if ($lock || !\array_key_exists($cycle, $this->known)) {
            $this->known[$cycle] = $this->store->find($cycle, $lock);
        }

        return $this->known[$cycle]['met'] ?? null;
    }

    /**
     * A town's board during its crisis. Any other town costs no query.
     *
     * @param array<string,Listing> $list
     * @param list<string>          $own  goods the town exports or makes
     * @param bool                  $lock an order holds the stock and prices on the outcome it locks
     *
     * @return array<string,Listing>
     */
    public function dress(string $port, array $list, int $tick, array $own, bool $lock = false): array
    {
        $crisis = $this->schedule->at($tick);
        if ($port !== ($crisis['port'] ?? null)) {
            return $list;
        }
        $stage = Schedule::stage($crisis, $tick < $crisis['peak'] ? null : $this->met($crisis['cycle'], $lock), $tick);
        foreach ($list as $good => $item) {
            $list[$good]['line'] = $this->schedule->dress($crisis['kind'], $stage, $good, $item['line'], \in_array($good, $own, true));
        }

        return $list;
    }

    /**
     * The crisis a sale of this good in this town helps with. Deliveries count until the hours of the
     * crisis are over, also after the goal was reached.
     *
     * @return Crisis|null
     */
    public function helps(string $port, string $good, int $tick): ?array
    {
        $crisis = $this->schedule->at($tick);

        return null !== $crisis && $port === $crisis['port'] && $tick >= $crisis['peak'] && $tick < $crisis['after']
            && \in_array($good, $this->schedule->kind($crisis['kind'])['needs'], true) ? $crisis : null;
    }

    /**
     * Counts a sale inside its own transaction, after the stock row. The receipt of the sale makes it
     * happen once.
     *
     * @param Crisis $crisis
     */
    public function help(array $crisis, int $userId, int $captainId, int $units, int $tick, int $nowMs): void
    {
        $cycle = $crisis['cycle'];
        $tally = $this->store->find($cycle, lock: true);
        if (null === $tally) {
            $this->open($crisis, $nowMs);
            $tally = $this->store->find($cycle, lock: true) ?? throw new \LogicException('The crisis was just opened.');
        }
        $before = $this->store->brought($cycle, $userId, lock: true);
        $tally['delivered'] += $units;
        $tally['fleets'] += 0 === $before ? 1 : 0;
        if ($tally['delivered'] >= $tally['goal']) {
            $tally['met'] ??= $tick;
        }
        $this->store->save($cycle, $tally, $userId, $units);
        // The board in the answer to this sale prices on the outcome that the sale itself decided.
        $this->known[$cycle] = $tally;
        $enough = $this->schedule->config['thanksUnits'];
        if ($before < $enough && $before + $units >= $enough) {
            $this->thank($captainId, $crisis['port'], $nowMs);
        }
        $this->news = $this->page($crisis, $tally, $before + $units, $tick);
    }

    /** The pennant and the entry in the log, once for a captain. */
    private function thank(int $captainId, string $port, int $nowMs): void
    {
        $row = $this->stories->find($captainId, lock: true);
        if (null === $row) {
            $this->stories->open($captainId);
            $row = $this->stories->find($captainId, lock: true) ?? throw new \LogicException('The stories were just opened.');
        }
        if (!$row['state']->met(self::THANKS[0])) {
            $row['state']->done[] = [...self::THANKS, 0, $nowMs, $port];
            $this->stories->save($captainId, $row, done: 1);
        }
    }

    /**
     * Puts the state of the sea's crisis in this answer: one indexed read, and four more statements for
     * the first captain of all to hear of it. Nothing is sent when the page holds this very state.
     */
    public function tell(int $userId, int $nowMs, ?string $held = null): void
    {
        $tick = intdiv($nowMs, Schedule::TICK_MS);
        $crisis = $this->schedule->at($tick);
        if (null === $crisis) {
            $this->news = 'calm' === $held ? null : ['v' => 'calm'];

            return;
        }
        $seen = $this->store->seen($crisis['cycle'], $userId);
        if (null === $seen) {
            $this->open($crisis, $nowMs);
            $seen = $this->store->seen($crisis['cycle'], $userId, lock: true) ?? throw new \LogicException('The crisis was just opened.');
        }
        $page = $this->page($crisis, $seen['tally'], $seen['yours'], $tick);
        $this->news = $held === $page['v'] ? null : $page;
    }

    /** @param Crisis $crisis */
    private function open(array $crisis, int $nowMs): void
    {
        $this->store->open($crisis['cycle'], $crisis['port'], $crisis['kind'], $this->schedule->goal($this->store->active($nowMs, $this->schedule->counted())));
    }

    /**
     * @param Crisis $crisis
     * @param Tally  $tally
     *
     * @return Page
     */
    private function page(array $crisis, array $tally, int $yours, int $tick): array
    {
        $stage = Schedule::stage($crisis, $tally['met'], $tick);

        return [
            // Names this very state, for a page to say what it holds.
            'v' => implode('.', [$crisis['cycle'], $stage, $tally['delivered'], $yours]),
            'id' => $crisis['cycle'], 'kind' => $crisis['kind'], 'port' => $crisis['port'], 'stage' => $stage,
            'untilMs' => Schedule::TICK_MS * Schedule::until($crisis, $stage, $tally['met']),
            'goal' => $tally['goal'], 'got' => $tally['delivered'], 'fleets' => $tally['fleets'], 'yours' => $yours,
        ] + (null === $tally['met'] ? [] : ['met' => true]);
    }

    /** @return News|null */
    public function news(): ?array
    {
        return $this->news;
    }

    /** Also before a second attempt at a sale: what the first one told never happened. */
    public function reset(): void
    {
        $this->news = null;
        $this->known = [];
        $this->stories->reset();
    }
}
