<?php

declare(strict_types=1);

namespace App\Crisis;

use App\Market\MarketRules;
use App\Market\RegionalEvents;
use App\World\SharedData;

/**
 * Which town is in trouble, and how far it has come (docs/town-crises.md). Pure: a function of the
 * seed, the half-hour tick and the tick at which the shared goal was reached. Nothing advances it,
 * no cron job and no daemon. Mirrors frontend/apps/ocean-lab/src/atlas/crisis/crisisRules.ts; both
 * pin shared/data/economy/crisis-parity.json.
 *
 * @phpstan-type Stage 'warning'|'peak'|'better'|'worse'
 * @phpstan-type Crisis array{cycle:int,kind:string,port:string,starts:int,peak:int,after:int,ends:int}
 * @phpstan-type Kind array{id:string,needs:list<string>,peakValuePercent:int,betterValuePercent:int,worseValuePercent:int,causes:array<Stage,string>}
 * @phpstan-type Config array{cycleTicks:int,warningTicks:int,peakTicks:int,aftermathTicks:int,goal:array{units:int,perCaptains:int,most:int,solo:int},thanksUnits:int,kinds:non-empty-list<Kind>,towns:non-empty-list<string>}
 *
 * @phpstan-import-type Line from MarketRules
 */
final class Schedule
{
    /** One market tick. */
    public const TICK_MS = 1_800_000;
    /** @var Config */
    public readonly array $config;
    private readonly string $seed;

    /** A null seed is the public one: solo play, dev and test. */
    public function __construct(string $sharedDataDir, ?int $seed = null, private readonly bool $enabled = true)
    {
        /** @var Config $config */
        $config = SharedData::json($sharedDataDir.'/economy/crises.json');
        $this->config = $config;
        $this->seed = 'crisis/'.($seed ?? 'public');
    }

    /** The container's factory: crises share the seed and the switch of the regional market events. */
    public static function fromEnv(string $sharedDataDir, string $marketEventSeed, string $environment, bool $marketEvents): self
    {
        return new self($sharedDataDir, MarketRules::eventSeed($marketEventSeed, $environment, $marketEvents), $marketEvents);
    }

    /** @return Crisis|null null in the quiet hours between two crises */
    public function at(int $tick): ?array
    {
        $c = $this->config;
        $phase = RegionalEvents::hash($this->seed.'/phase') % $c['cycleTicks'];
        $cycle = (int) floor(($tick - $phase) / $c['cycleTicks']);
        $starts = $phase + $cycle * $c['cycleTicks'];
        $peak = $starts + $c['warningTicks'];
        $after = $peak + $c['peakTicks'];
        $ends = $after + $c['aftermathTicks'];
        if (!$this->enabled || $tick >= $ends) {
            return null;
        }

        return [
            'cycle' => $cycle, 'kind' => $c['kinds'][RegionalEvents::hash($this->seed.'/kind/'.$cycle) % \count($c['kinds'])]['id'],
            'port' => $this->town($cycle),
            'starts' => $starts, 'peak' => $peak, 'after' => $after, 'ends' => $ends,
        ];
    }

    /** Odd and even cycles draw from different halves, so no town is struck twice running. */
    private function town(int $cycle): string
    {
        $towns = $this->config['towns'];

        return $towns[2 * (RegionalEvents::hash($this->seed.'/town/'.$cycle) % intdiv(\count($towns), 2)) + abs($cycle % 2)];
    }

    /**
     * Relief comes with the half hour after the one in which the goal was reached, so that no price
     * moves within a half hour.
     *
     * @param Crisis $crisis
     *
     * @return Stage
     */
    public static function stage(array $crisis, ?int $metTick, int $tick): string
    {
        return match (true) {
            $tick < $crisis['peak'] => 'warning',
            null !== $metTick && $tick > $metTick => 'better',
            $tick < $crisis['after'] => 'peak',
            default => 'worse',
        };
    }

    /**
     * The first tick after this stage. Once the goal is reached that is the next half hour.
     *
     * @param Crisis $crisis
     * @param Stage  $stage
     */
    public static function until(array $crisis, string $stage, ?int $metTick): int
    {
        return match ($stage) {
            'warning' => $crisis['peak'], 'peak' => null === $metTick ? $crisis['after'] : $metTick + 1, default => $crisis['ends'],
        };
    }

    /** @return Kind */
    public function kind(string $id): array
    {
        return array_column($this->config['kinds'], null, 'id')[$id] ?? throw new \LogicException('Unknown crisis: '.$id);
    }

    /** The most captains that can still raise the goal. */
    public function counted(): int
    {
        $goal = $this->config['goal'];

        return intdiv($goal['most'], $goal['units']) * $goal['perCaptains'];
    }

    /** One load for each few captains of the last week, within bounds. */
    public function goal(int $captains): int
    {
        $goal = $this->config['goal'];

        return min($goal['most'], $goal['units'] * max(1, intdiv($captains + $goal['perCaptains'] - 1, $goal['perCaptains'])));
    }

    /**
     * The one place a crisis touches a market line: what the town pays and asks, and what it keeps.
     * The stock and its recovery stay as they are, so replaying a line never needs the outcome.
     *
     * @param Stage $stage
     * @param Line  $line
     * @param bool  $own   whether the town exports or makes this good
     *
     * @return Line
     */
    public function dress(string $kindId, string $stage, string $good, array $line, bool $own): array
    {
        $kind = $this->kind($kindId);
        $needed = \in_array($good, $kind['needs'], true);
        $percent = match (true) {
            $needed && 'peak' === $stage => $kind['peakValuePercent'],
            !$needed && $own && 'better' === $stage => $kind['betterValuePercent'],
            !$needed && $own && 'worse' === $stage => $kind['worseValuePercent'],
            default => 0,
        };
        if ($needed && 'better' !== $stage) {
            $line['residentReserve'] = 2 * $line['target'];
        } elseif (0 === $percent) {
            return $line;
        }

        // 'Famished' stays: a sale that ends a famine is recognised by it (MarketRules::endsFamine).
        $cause = 'Famished' === ($line['cause'] ?? null) ? $line['cause'] : $kind['causes'][$stage];

        return [...$line, 'value' => max(1, intdiv($line['value'] * (100 + $percent), 100)), 'cause' => $cause];
    }
}
