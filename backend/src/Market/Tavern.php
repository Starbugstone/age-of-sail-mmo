<?php

declare(strict_types=1);

namespace App\Market;

use App\World\WorldMap;
use Psr\Clock\ClockInterface;

final class Tavern
{
    /** @var array{radiusKm:int,active:string,due:string,short:string,glut:string} */
    private array $templates;

    public function __construct(string $sharedDataDir, private readonly MarketBook $book, private readonly WorldMap $world, private readonly ClockInterface $clock, private readonly MarketRules $rules)
    {
        $this->templates = json_decode((string) file_get_contents($sharedDataDir.'/economy/rumours.json'), true, 8, JSON_THROW_ON_ERROR);
    }

    /** @return list<string> */
    public function hear(string $port, int $account): array
    {
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());
        $lines = $this->eventsAt($port, $tick, $this->rules);
        $here = $this->world->settlement($port)['pos'] ?? throw new MarketRefusal('port_unknown', 'Unknown port.');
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
                $kind = 'scarce' === $quote['stockBand'] ? 'short' : ('scarce' === $quote['roomBand'] ? 'glut' : null);
                if (null !== $kind) {
                    $lines[] = strtr($this->templates[$kind], ['{town}' => $town['name'], '{good}' => strtolower($this->rules->name($good))]).(isset($quote['cause']) ? ' '.$quote['cause'] : '');
                    break;
                }
            }
        }

        return array_slice($lines, 0, 3);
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
                    $lines[] = strtr($this->templates[$event['start'] > $tick ? 'due' : 'active'], [
                        '{region}' => $rules->events()->regionName($event['region']),
                        '{event}' => strtolower($kind['label'] ?? $event['kind']),
                        '{cause}' => $kind['cause'] ?? '',
                        '{good}' => strtolower($this->rules->name($event['commodity'])),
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
