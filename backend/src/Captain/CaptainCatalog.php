<?php

declare(strict_types=1);

namespace App\Captain;

use App\Economy\CommandInput;

/**
 * The shared data definitions the server rules read (../shared/data, the same files the game
 * reads). Loaded once per instance; a malformed file is a deployment error and throws.
 *
 * @phpstan-type Point array{x: float, z: float}
 * @phpstan-type Hull array{id: string, name: string, cargoCapacityKg: int, maxSpeedMs: float}
 * @phpstan-type Commodity array{id: string, name: string, unitMassKg: int, stackLimit: int}
 * @phpstan-type Settlement array{id: string, name: string, harbour: Point, dockRadiusM: float}
 * @phpstan-type Price array{buy: int, sell: int}
 * @phpstan-type Data array{
 *     hulls: array<string, Hull>,
 *     itemPrices: array<string, int>,
 *     starterHull: string,
 *     commodities: array<string, Commodity>,
 *     prices: array<string, array<string, Price>>,
 *     startingPurseMinor: int,
 *     entrepotSlots: int,
 *     settlements: array<string, Settlement>,
 *     spawn: Point,
 *     passageSpeedCapMs: float,
 *     palette: array<string, list<string>>,
 *     toggles: list<string>,
 * }
 */
final class CaptainCatalog
{
    /**
     * Files whose bytes make the rules version, besides every ships/*.json. The game build hashes
     * the same list the same way (docs/api.md#rules-version).
     */
    public const RULES_FILES = [
        'captain/wardrobe.json',
        'economy/commodities.json',
        'economy/lab-shipyard.json',
        'economy/lab-trade.json',
        'economy/online-interim.json',
        'economy/settlements.json',
    ];

    /** @var Data|null */
    private ?array $data = null;
    private ?string $rulesVersion = null;

    public function __construct(private readonly string $sharedDataDir)
    {
    }

    /**
     * First 12 hex digits of sha256 over, for each rules file in byte order of its path:
     * "<path>\n<sha256 hex of the file bytes>\n".
     */
    public function rulesVersion(): string
    {
        if (null === $this->rulesVersion) {
            $joined = '';
            foreach ($this->rulesFiles() as $relative) {
                $joined .= $relative."\n".hash('sha256', $this->read($relative))."\n";
            }
            $this->rulesVersion = substr(hash('sha256', $joined), 0, 12);
        }

        return $this->rulesVersion;
    }

    /** @return list<string> paths relative to shared/data, sorted */
    public function rulesFiles(): array
    {
        $ships = glob($this->path('ships/*.json')) ?: [];
        $files = [...self::RULES_FILES, ...array_map(static fn (string $f): string => 'ships/'.basename($f), $ships)];
        sort($files, \SORT_STRING);

        return $files;
    }

    public function startingPurseMinor(): int
    {
        return $this->data()['startingPurseMinor'];
    }

    /** The only hull the shipyard prices at 0 (lab-shipyard.json): every new captain sails it. */
    public function starterHull(): string
    {
        return $this->data()['starterHull'];
    }

    /** @return Hull|null */
    public function hull(string $id): ?array
    {
        return $this->data()['hulls'][$id] ?? null;
    }

    /** Price of a hull or outfit in soldi, or null for an unknown item. */
    public function itemPrice(string $id): ?int
    {
        return $this->data()['itemPrices'][$id] ?? null;
    }

    /** @return list<string> */
    public function itemIds(): array
    {
        return array_keys($this->data()['itemPrices']);
    }

    /** @return Commodity|null */
    public function commodity(string $id): ?array
    {
        return $this->data()['commodities'][$id] ?? null;
    }

    /** @return list<string> */
    public function commodityIds(): array
    {
        return array_keys($this->data()['commodities']);
    }

    /** @return Price|null fixed lab price per unit at a settlement */
    public function price(string $settlementId, string $commodityId): ?array
    {
        return $this->data()['prices'][$settlementId][$commodityId] ?? null;
    }

    public function entrepotSlots(): int
    {
        return $this->data()['entrepotSlots'];
    }

    /** @return Settlement|null */
    public function settlement(string $id): ?array
    {
        return $this->data()['settlements'][$id] ?? null;
    }

    /** @return list<string> */
    public function settlementIds(): array
    {
        return array_keys($this->data()['settlements']);
    }

    /** @return Point region spawn point (world/lab-region/manifest.json) */
    public function spawn(): array
    {
        return $this->data()['spawn'];
    }

    public function passageSpeedCapMs(): float
    {
        return $this->data()['passageSpeedCapMs'];
    }

    /** @return array<string, list<string>> wardrobe slot => allowed palette keys */
    public function palette(): array
    {
        return $this->data()['palette'];
    }

    /** @return list<string> boolean look toggles */
    public function lookToggles(): array
    {
        return $this->data()['toggles'];
    }

    /**
     * Mass in kg of the given hold contents; unknown commodities count as 0 (the audit reports them).
     *
     * @param array<string, int> $hold
     */
    public function holdMassKg(array $hold): int
    {
        $mass = 0;
        foreach ($hold as $commodity => $units) {
            $mass += ($this->commodity($commodity)['unitMassKg'] ?? 0) * $units;
        }

        return $mass;
    }

    /** @return Data */
    private function data(): array
    {
        return $this->data ??= $this->load();
    }

    /** @return Data */
    private function load(): array
    {
        $hulls = [];
        foreach ($this->rulesFiles() as $relative) {
            if (!str_starts_with($relative, 'ships/')) {
                continue;
            }
            $ship = $this->json($relative);
            $id = self::id($ship['id'] ?? null, $relative);
            $hulls[$id] = [
                'id' => $id,
                'name' => self::str($ship['name'] ?? null, $relative),
                'cargoCapacityKg' => self::int($ship['cargoCapacityKg'] ?? null, $relative),
                'maxSpeedMs' => self::num($ship['maxSpeedMs'] ?? null, $relative),
            ];
        }

        $yard = $this->json('economy/lab-shipyard.json');
        $itemPrices = [];
        $starters = [];
        foreach (self::obj($yard['hulls'] ?? null, 'lab-shipyard hulls') as $id => $price) {
            $id = self::id($id, 'lab-shipyard hulls');
            if (!isset($hulls[$id])) {
                throw new \RuntimeException(\sprintf('lab-shipyard.json prices hull "%s" without ships/%s.json.', $id, $id));
            }
            $itemPrices[$id] = self::int($price, 'lab-shipyard hulls');
            if (0 === $itemPrices[$id]) {
                $starters[] = $id;
            }
        }
        foreach (self::obj($yard['outfits'] ?? null, 'lab-shipyard outfits') as $id => $price) {
            $itemPrices[self::id($id, 'lab-shipyard outfits')] = self::int($price, 'lab-shipyard outfits');
        }
        if (1 !== \count($starters)) {
            throw new \RuntimeException('lab-shipyard.json must price exactly one hull at 0 (the starter hull).');
        }

        $commodities = [];
        foreach (self::obj($this->json('economy/commodities.json')['commodities'] ?? null, 'commodities') as $c) {
            $c = self::obj($c, 'commodities');
            $id = self::id($c['id'] ?? null, 'commodities');
            $commodities[$id] = [
                'id' => $id,
                'name' => self::str($c['name'] ?? null, 'commodities'),
                'unitMassKg' => self::int($c['unitMassKg'] ?? null, 'commodities'),
                'stackLimit' => self::int($c['stackLimit'] ?? null, 'commodities'),
            ];
        }

        $settlements = [];
        foreach (self::obj($this->json('economy/settlements.json')['settlements'] ?? null, 'settlements') as $s) {
            $s = self::obj($s, 'settlements');
            $id = self::id($s['id'] ?? null, 'settlements');
            $settlements[$id] = [
                'id' => $id,
                'name' => self::str($s['name'] ?? null, 'settlements'),
                'harbour' => self::point($s['harbour'] ?? null, 'settlements'),
                'dockRadiusM' => self::num($s['dockRadiusM'] ?? null, 'settlements'),
            ];
        }

        $trade = $this->json('economy/lab-trade.json');
        $prices = [];
        foreach (self::obj($trade['prices'] ?? null, 'lab-trade prices') as $settlementId => $list) {
            $settlementId = self::id($settlementId, 'lab-trade prices');
            if (!isset($settlements[$settlementId])) {
                throw new \RuntimeException(\sprintf('lab-trade.json prices unknown settlement "%s".', $settlementId));
            }
            foreach (self::obj($list, 'lab-trade prices') as $commodityId => $price) {
                $commodityId = self::id($commodityId, 'lab-trade prices');
                if (!isset($commodities[$commodityId])) {
                    throw new \RuntimeException(\sprintf('lab-trade.json prices unknown commodity "%s".', $commodityId));
                }
                $price = self::obj($price, 'lab-trade prices');
                $prices[$settlementId][$commodityId] = [
                    'buy' => self::int($price['buy'] ?? null, 'lab-trade prices'),
                    'sell' => self::int($price['sell'] ?? null, 'lab-trade prices'),
                ];
            }
        }

        $manifest = $this->json('world/lab-region/manifest.json');
        $wardrobe = $this->json('captain/wardrobe.json');
        $palette = [];
        foreach (self::obj($wardrobe['palette'] ?? null, 'wardrobe palette') as $slot => $colours) {
            $palette[self::str($slot, 'wardrobe palette')] = array_map(
                static fn (mixed $key): string => self::str($key, 'wardrobe palette'),
                array_keys(self::obj($colours, 'wardrobe palette')),
            );
        }
        $toggles = array_map(
            static fn (mixed $t): string => self::str($t, 'wardrobe toggles'),
            array_values(self::obj($wardrobe['toggles'] ?? null, 'wardrobe toggles')),
        );

        return [
            'hulls' => $hulls,
            'itemPrices' => $itemPrices,
            'starterHull' => $starters[0],
            'commodities' => $commodities,
            'prices' => $prices,
            'startingPurseMinor' => self::int($trade['startingPurseMinor'] ?? null, 'lab-trade startingPurseMinor'),
            'entrepotSlots' => self::int($trade['entrepotSlots'] ?? null, 'lab-trade entrepotSlots'),
            'settlements' => $settlements,
            'spawn' => self::point(self::obj($manifest['spawn'] ?? null, 'manifest spawn')['pos'] ?? null, 'manifest spawn'),
            'passageSpeedCapMs' => self::num($this->json('economy/online-interim.json')['passageSpeedCapMs'] ?? null, 'online-interim'),
            'palette' => $palette,
            'toggles' => $toggles,
        ];
    }

    private function read(string $relative): string
    {
        $raw = @file_get_contents($this->path($relative));
        if (false === $raw) {
            throw new \RuntimeException(\sprintf('Cannot read shared data file "%s".', $relative));
        }

        return $raw;
    }

    /** @return array<array-key, mixed> */
    private function json(string $relative): array
    {
        $data = json_decode($this->read($relative), true, 64, \JSON_THROW_ON_ERROR);

        return self::obj($data, $relative);
    }

    private function path(string $relative): string
    {
        return rtrim($this->sharedDataDir, '/').'/'.$relative;
    }

    /** @return array<array-key, mixed> */
    private static function obj(mixed $value, string $where): array
    {
        return \is_array($value) ? $value : throw new \RuntimeException(\sprintf('Shared data: %s is not an object or list.', $where));
    }

    private static function str(mixed $value, string $where): string
    {
        return \is_string($value) && '' !== $value ? $value : throw new \RuntimeException(\sprintf('Shared data: %s has a missing string.', $where));
    }

    private static function id(mixed $value, string $where): string
    {
        $id = self::str($value, $where);

        return CommandInput::catalogId($id) ?? throw new \RuntimeException(\sprintf('Shared data: %s has the malformed id "%s".', $where, $id));
    }

    private static function int(mixed $value, string $where): int
    {
        return \is_int($value) && $value >= 0 ? $value : throw new \RuntimeException(\sprintf('Shared data: %s needs a non-negative integer.', $where));
    }

    private static function num(mixed $value, string $where): float
    {
        return (\is_int($value) || \is_float($value)) && $value >= 0 ? (float) $value : throw new \RuntimeException(\sprintf('Shared data: %s needs a non-negative number.', $where));
    }

    /** @return Point */
    private static function point(mixed $value, string $where): array
    {
        $p = self::obj($value, $where);
        $x = $p['x'] ?? null;
        $z = $p['z'] ?? null;
        if (!(\is_int($x) || \is_float($x)) || !(\is_int($z) || \is_float($z))) {
            throw new \RuntimeException(\sprintf('Shared data: %s needs a point {x, z}.', $where));
        }

        return ['x' => (float) $x, 'z' => (float) $z];
    }
}
