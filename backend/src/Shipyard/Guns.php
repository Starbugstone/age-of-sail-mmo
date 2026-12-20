<?php

declare(strict_types=1);

namespace App\Shipyard;

use App\Market\MarketRefusal;

/**
 * Each purchased pair permanently occupies the same station on port and starboard.
 * The station is part of the idempotent order, so an outdated yard cannot silently
 * buy a second pair after another tab fits the first.
 *
 * @phpstan-type Gun array{name:string, massKg:int, priceMinor:int, crew:int, rangeM:int, reloadSec:int, damage:int}
 */
final class Guns
{
    /** @var array<int, Gun> */
    private array $guns;
    /** @var array<string, array{slotsPerSide:int,gunCrew:int}> */
    private array $hulls;

    public function __construct(string $sharedDataDir)
    {
        $data = json_decode((string) file_get_contents($sharedDataDir.'/ships/guns.json'), true, flags: JSON_THROW_ON_ERROR);
        $this->guns = $data['guns'];
        $this->hulls = $data['hulls'];
    }

    /** @return Gun|null */
    public function gun(string $item): ?array
    {
        if (!str_starts_with($item, 'gun-') || !Refits::known($item)) {
            return null;
        }
        [, $calibre] = explode('-', $item);

        return $this->guns[(int) $calibre];
    }

    public function price(string $item): ?int
    {
        $gun = $this->gun($item);

        return $gun ? 2 * $gun['priceMinor'] : null;
    }

    /**
     * One gun per side per station. Check the same hull, station and crew limits as the yard
     * even if a historical loadout predates those limits.
     *
     * @return array<int,Gun>
     */
    public function battery(string $hull, int $refits): array
    {
        $stations = $items = [];
        foreach (Refits::names($refits) as $item) {
            $gun = $this->gun($item);
            if (!$gun) {
                continue;
            }
            try {
                $this->check($hull, $items, $item);
            } catch (MarketRefusal) {
                return [];
            }
            $items[] = $item;
            $stations[(int) explode('-', $item)[2]] = $gun;
        }

        return $stations;
    }

    public function name(string $item): ?string
    {
        $gun = $this->gun($item);

        return $gun ? $gun['name'].' pair · station '.explode('-', $item)[2] : null;
    }

    /** @param list<string> $items */
    public function mass(array $items): int
    {
        $mass = 0;
        foreach ($items as $item) {
            $mass += 2 * ($this->gun($item)['massKg'] ?? 0);
        }

        return $mass;
    }

    /** @param list<string> $items */
    public function check(string $hull, array $items, string $next): void
    {
        $gun = $this->gun($next);
        if (!$gun) {
            return;
        }
        $limits = $this->hulls[$hull] ?? null;
        $pairs = 0;
        $crew = 2 * $gun['crew'];
        foreach ($items as $item) {
            $other = $this->gun($item);
            if ($other) {
                ++$pairs;
                $crew += 2 * $other['crew'];
            }
        }
        if (!$limits || $pairs >= $limits['slotsPerSide'] || (int) explode('-', $next)[2] !== $pairs + 1) {
            throw new MarketRefusal('gun_station', 'The gun station is unavailable. Refresh the shipyard.');
        }
        if ($crew > $limits['gunCrew']) {
            throw new MarketRefusal('gun_crew', 'Not enough gunners to work both broadsides.');
        }
    }
}
