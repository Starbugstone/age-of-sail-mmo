<?php

declare(strict_types=1);

namespace App\Captain;

use App\Company\Officers;
use App\Economy\CommandInput;
use App\Economy\Rules\EconomyCatalogue;
use App\Shipyard\Guns;
use App\World\SharedData;

/**
 * The shared data definitions the server rules read (../shared/data, the same files the game
 * reads). Loaded once per instance; a malformed file is a deployment error and throws.
 * Commodities, the shipyard and the starting purse come from EconomyCatalogue; this class adds
 * hull details and the wardrobe.
 *
 * @phpstan-type Hull array{id: string, name: string, cargoCapacityKg: int, maxSpeedMs: float}
 * @phpstan-type Commodity array{id: string, name: string, unitMassKg: int, stackLimit: int}
 * @phpstan-type Data array{
 *     hulls: array<string, Hull>,
 *     refits: array<string, string>,
 *     palette: array<string, list<string>>,
 *     dyes: array<string, array<string, string>>,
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
        'economy/settlements.json',
    ];

    /** @var Data|null */
    private ?array $data = null;
    private ?Guns $guns = null;
    private ?Officers $officers = null;
    private ?EconomyCatalogue $economy = null;
    private ?string $rulesVersion = null;
    /** @var array<string, Commodity>|null */
    private ?array $goods = null;
    /** @var array<string,string>|null */
    private ?array $fish = null;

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
            $files = $this->rulesFiles();
            $this->rulesVersion = SharedData::compiled('rules-version', array_map(fn (string $f): string => $this->path($f), $files), function () use ($files): array {
                $joined = '';
                foreach ($files as $relative) {
                    $joined .= $relative."\n".hash('sha256', SharedData::text($this->path($relative)))."\n";
                }

                return [substr(hash('sha256', $joined), 0, 12)];
            })[0];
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

    /** The economy catalogue's view of the same shared data (one parser for commodities, cargo and the yard). */
    public function economy(): EconomyCatalogue
    {
        return $this->economy ??= EconomyCatalogue::fromSharedData($this->sharedDataDir);
    }

    public function startingPurseMinor(): int
    {
        return $this->economy()->startingPurseMinor;
    }

    /** The hull every new captain sails, priced 0 at the shipyard. */
    public function starterHull(): string
    {
        $hull = EconomyCatalogue::STARTER_HULL;
        if (null === $this->hull($hull)) {
            throw new \RuntimeException(\sprintf('Shared data: the starter hull "%s" has no ships file.', $hull));
        }

        return $hull;
    }

    /** @return Hull|null */
    public function hull(string $id): ?array
    {
        return $this->data()['hulls'][$id] ?? null;
    }

    public function guns(): Guns
    {
        return $this->guns ??= new Guns($this->sharedDataDir);
    }

    public function officers(): Officers
    {
        return $this->officers ??= new Officers($this->sharedDataDir);
    }

    /** @param list<string> $items */
    public function cargoCapacityKg(string $hull, array $items): int
    {
        return max(0, ($this->hull($hull)['cargoCapacityKg'] ?? 0) - $this->guns()->mass($items));
    }

    /** Price of a hull or outfit in soldi, or null for an unknown item. */
    public function itemPrice(string $id): ?int
    {
        return $this->economy()->itemPrice($id) ?? $this->guns()->price($id);
    }

    public function itemName(string $id): string
    {
        return $this->hull($id)['name'] ?? $this->data()['refits'][$id] ?? $this->guns()->name($id) ?? ucfirst(str_replace('-', ' ', $id));
    }

    /** @return array<string,string> fish cargo ids and names, including the ordinary reef catch */
    public function fish(): array
    {
        if (null === $this->fish) {
            /** @var array<string,array{id:string,name:string}> $catches */
            $catches = $this->json('economy/commodities.json')['offshoreCatches'];
            $this->fish = ['fresh-fish' => 'Fresh fish', ...array_column($catches, 'name', 'id')];
        }

        return $this->fish;
    }

    /**
     * A staple, offshore catch or Mediterranean regional good.
     *
     * @return Commodity|null
     */
    public function commodity(string $id): ?array
    {
        $c = $this->economy()->commodity($id);
        if (null !== $c) {
            return ['id' => $c->id, 'name' => $c->name, 'unitMassKg' => $c->unitMassKg, 'stackLimit' => $c->stackLimit];
        }
        if (isset($this->fish()[$id])) {
            $crate = $this->economy()->commodity('fresh-fish') ?? throw new \LogicException('Missing fresh fish.');

            return ['id' => $id, 'name' => $this->fish()[$id], 'unitMassKg' => $crate->unitMassKg, 'stackLimit' => $crate->stackLimit];
        }
        if (null === $this->goods) {
            /** @var array{goods: list<Commodity>} $data */
            $data = $this->json('economy/goods.json');
            $this->goods = [];
            foreach ($data['goods'] as $g) {
                $this->goods[$g['id']] = ['id' => $g['id'], 'name' => $g['name'], 'unitMassKg' => $g['unitMassKg'], 'stackLimit' => $g['stackLimit']];
            }
        }

        return $this->goods[$id] ?? null;
    }

    /** @return array<string, list<string>> wardrobe slot => allowed palette keys */
    public function palette(): array
    {
        return $this->data()['palette'];
    }

    /** @return array<string, array<string, string>> wardrobe slot => palette key => the colour the game draws (#rrggbb) */
    public function dyes(): array
    {
        return $this->data()['dyes'];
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
            if (!str_starts_with($relative, 'ships/') || \in_array($relative, ['ships/guns.json', 'ships/repairs.json'], true)) {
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

        $refits = [];
        $yard = $this->json('economy/lab-shipyard.json');
        foreach (self::obj($yard['refitNames'] ?? null, 'shipyard refits') as $id => $name) {
            $refits[self::id($id, 'shipyard refits')] = self::str($name, 'shipyard refits');
        }
        $wardrobe = $this->json('captain/wardrobe.json');
        $palette = $dyes = [];
        foreach (self::obj($wardrobe['palette'] ?? null, 'wardrobe palette') as $slot => $colours) {
            $slot = self::str($slot, 'wardrobe palette');
            foreach (self::obj($colours, 'wardrobe palette') as $key => $hex) {
                $palette[$slot][] = self::str($key, 'wardrobe palette');
                $dyes[$slot][(string) $key] = self::str($hex, 'wardrobe palette');
            }
        }
        $toggles = array_map(
            static fn (mixed $t): string => self::str($t, 'wardrobe toggles'),
            array_values(self::obj($wardrobe['toggles'] ?? null, 'wardrobe toggles')),
        );

        return [
            'hulls' => $hulls,
            'refits' => $refits,
            'palette' => $palette,
            'dyes' => $dyes,
            'toggles' => $toggles,
        ];
    }

    /** @return array<array-key, mixed> */
    private function json(string $relative): array
    {
        return SharedData::json($this->path($relative));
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
}
