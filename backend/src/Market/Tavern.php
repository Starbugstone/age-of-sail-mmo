<?php

declare(strict_types=1);

namespace App\Market;

use App\World\WorldMap;
use Psr\Clock\ClockInterface;

final class Tavern
{
    /** @var array{radiusKm:int,active:string,due:string,short:string,glut:string} */
    private array $templates;

    public function __construct(string $sharedDataDir, private readonly MarketIndex $index, private readonly WorldMap $world, private readonly ClockInterface $clock, private readonly MarketRules $rules)
    {
        $this->templates = json_decode((string) file_get_contents($sharedDataDir.'/economy/rumours.json'), true, 8, JSON_THROW_ON_ERROR);
    }

    /** @return list<string> */
    public function hear(string $port): array
    {
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());
        $lines = $this->eventsAt($port, $tick, $this->rules);
        if (count($lines) < 3) {
            foreach ($this->index->news($this->index->snapshot(), $port, 3) as $news) {
                if ($news['km'] <= $this->templates['radiusKm']) {
                    $lines[] = strtr($this->templates[$news['kind']], ['{town}' => $news['name'], '{good}' => strtolower($this->rules->name($news['commodity']))]);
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
                    $lines[] = strtr($this->templates[$event['start'] > $tick ? 'due' : 'active'], [
                        '{region}' => $rules->events()->regionName($event['region']),
                        '{event}' => strtolower($rules->events()->kind($event['kind'])['label'] ?? $event['kind']),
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
