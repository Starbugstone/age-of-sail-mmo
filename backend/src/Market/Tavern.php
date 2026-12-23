<?php

declare(strict_types=1);

namespace App\Market;

use App\Kraken\EncounterStore;
use App\Kraken\Schedule;
use App\World\SharedData;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;

final class Tavern
{
    /** @var array{food:array{harbourKm:int,urgentPercent:int,warningPercent:int,warningHours:int,urgentHours:int,hours:int,maxPorts:int,tavernLimit:int},radiusKm:int,properNames:list<string>,articleRegions:list<string>,forecasts:array<string,string>,active:list<string>,due:list<string>,short:list<string>,glut:list<string>} */
    private array $templates;

    public function __construct(string $sharedDataDir, private readonly MarketBook $book, private readonly WorldMap $world, private readonly ClockInterface $clock, private readonly MarketRules $rules, private readonly PortMarket $market, private readonly ?Schedule $kraken = null, private readonly ?EncounterStore $encounters = null)
    {
        /** @var array{food:array{harbourKm:int,urgentPercent:int,warningPercent:int,warningHours:int,urgentHours:int,hours:int,maxPorts:int,tavernLimit:int},radiusKm:int,properNames:list<string>,articleRegions:list<string>,forecasts:array<string,string>,active:list<string>,due:list<string>,short:list<string>,glut:list<string>} $templates */
        $templates = SharedData::json($sharedDataDir.'/economy/rumours.json');
        $this->templates = $templates;
    }

    /** @return list<string> */
    public function hear(string $port, int $account): array
    {
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());
        $lines = $this->eventsAt($port, $tick, $this->rules);
        $here = $this->world->settlement($port)['pos'] ?? throw new MarketRefusal('port_unknown', 'Unknown port.');
        $now = (int) $this->clock->now()->format('Uv');
        $rumour = $this->kraken?->rumour($here['x'], $here['z'], $now);
        $window = $this->kraken?->visible($now);
        if ($rumour && $window && !$this->encounters?->resolved($window['startsMs'])) {
            array_unshift($lines, $rumour);
        }
        foreach ($this->book->entries($account) as $id => $entry) {
            if (count($lines) >= 3) {
                break;
            }
            $town = $this->world->settlement($id);
            if (!$town || $port === $id || hypot($here['x'] - $town['pos']['x'], $here['z'] - $town['pos']['z']) > 1000 * $this->templates['radiusKm']) {
                continue;
            }
            foreach ($entry['snapshot'] as $good => $item) {
                $quote = $item['quote'];
                // Dated food reports have their own presentation. Never repeat an old famine as fresh gossip.
                if ('Famished' === ($quote['cause'] ?? null)) {
                    continue;
                }
                $kind = 'scarce' === $quote['stockBand'] ? 'short' : ('scarce' === $quote['roomBand'] ? 'glut' : null);
                if (null !== $kind) {
                    $words = $this->wording($this->templates[$kind], $port, $tick, count($lines));
                    $lines[] = strtr($words, ['{town}' => $town['name'], '{good}' => $this->good($good, $this->rules)]).(isset($quote['cause']) ? ' '.$quote['cause'] : '');
                    break;
                }
            }
        }

        return array_slice($lines, 0, 3);
    }

    /**
     * Give each speaker in a round a different line. No account data enters the choice.
     *
     * @param list<string> $choices
     */
    private function wording(array $choices, string $port, int $tick, int $speaker): string
    {
        return $choices[(crc32($port) + $tick + $speaker) % count($choices)];
    }

    private function good(string $id, MarketRules $rules): string
    {
        $name = $rules->name($id);

        return in_array($id, $this->templates['properNames'], true) ? $name : lcfirst($name);
    }

    /**
     * One bounded batch for a verified shore visit. Prefer towns with disrupted supplies,
     * but also sample neighbouring markets where captains may have emptied the stalls.
     *
     * @return list<array{port:string,observedAt:int,source:string,severity?:string}>
     */
    public function foodReports(string $port, int $now): array
    {
        $config = $this->templates['food'];
        $towns = $this->world->settlements();
        $here = $towns[$port]['pos'] ?? throw new MarketRefusal('port_unknown', 'Unknown port.');
        $tick = $this->rules->tick(intdiv($now, 1000));
        $range = $priority = [];
        foreach ($towns as $id => $town) {
            $metres = hypot($town['pos']['x'] - $here['x'], $town['pos']['z'] - $here['z']);
            if ($id === $port || $metres > 1000 * $config['harbourKm']) {
                continue;
            }
            $range[$id] = $metres;
            $late = $this->rules->events()->foodDelays($id, $town['rank'], $tick - 2, $tick + 1);
            $priority[$id] = $metres + ($late ? 0 : 1000 * $config['harbourKm']);
        }
        asort($priority);
        $ranks = [];
        foreach (array_slice($priority, 0, $config['maxPorts'], true) as $id => $score) {
            $ranks[$id] = $towns[$id]['rank'];
        }
        $urgent = $local = $warnings = [];
        foreach ($this->market->batch('grain', $ranks, $now) as $id => $items) {
            $fullest = 0;
            $famished = true;
            $disrupted = false;
            foreach ($items as $item) {
                $cause = $item['line']['cause'] ?? null;
                $famished = $famished && 'Famished' === $cause;
                $disrupted = $disrupted || $this->rules->events()->foodDelayCause() === $cause;
                $fullest = max($fullest, 100 * $item['stock'] / $item['line']['target']);
            }
            if (!$items) {
                continue;
            }
            if (!$famished) {
                if ($disrupted && $fullest < $config['warningPercent'] && $range[$id] <= 1000 * $this->templates['radiusKm']) {
                    $warnings[$id] = $range[$id];
                }
                continue;
            }
            if ($fullest < $config['urgentPercent']) {
                $urgent[$id] = $range[$id];
            }
            if ($range[$id] <= 1000 * $this->templates['radiusKm']) {
                $local[$id] = $range[$id];
            }
        }
        asort($urgent);
        asort($local);
        asort($warnings);
        $reports = [];
        $nearest = array_key_first($urgent);
        if (null !== $nearest) {
            $reports[] = ['port' => $nearest, 'observedAt' => $now, 'source' => 'harbour', 'severity' => 'severe'];
            unset($local[$nearest]);
        }
        foreach (array_slice($local + $warnings, 0, $config['tavernLimit'], true) as $id => $metres) {
            $report = ['port' => $id, 'observedAt' => $now, 'source' => 'tavern'];
            if (isset($warnings[$id])) {
                $report['severity'] = 'warning';
            } elseif (isset($urgent[$id])) {
                $report['severity'] = 'severe';
            }
            $reports[] = $report;
        }

        return $reports;
    }

    /** @return list<string> */
    public function eventsAt(string $port, int $tick, MarketRules $rules): array
    {
        $here = $this->world->settlement($port)['pos'] ?? throw new MarketRefusal('port_unknown', 'Unknown port.');
        $lines = [];
        foreach ($rules->events()->between($tick, $tick + 25) as $event) {
            foreach ($rules->events()->ports($event['region']) as $id) {
                $pos = $this->world->settlement($id)['pos'] ?? null;
                if (null !== $pos && hypot($here['x'] - $pos['x'], $here['z'] - $pos['z']) <= 1000 * $this->templates['radiusKm']) {
                    $kind = $rules->events()->kind($event['kind']);
                    $choices = $this->templates[$event['start'] > $tick ? 'due' : 'active'];
                    $article = in_array($event['region'], $this->templates['articleRegions'], true) ? 'the ' : '';
                    $lines[] = strtr($this->wording($choices, $port, $tick, count($lines)), [
                        '{region}' => $article.$rules->events()->regionName($event['region']),
                        '{event}' => $this->templates['forecasts'][$event['kind']] ?? lcfirst($kind['label'] ?? $event['kind']),
                        '{cause}' => $kind['cause'] ?? '',
                        '{good}' => $this->good($event['commodity'], $rules),
                    ]);
                    break;
                }
            }
            if (3 === count($lines)) {
                return $lines;
            }
        }

        return $lines;
    }
}
