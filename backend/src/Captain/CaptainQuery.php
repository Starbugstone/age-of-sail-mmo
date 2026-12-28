<?php

declare(strict_types=1);

namespace App\Captain;

use App\Faction\SignalRules;
use App\Faction\SignalService;
use App\Market\MarketRules;
use App\World\WorldMap;

/**
 * Read-only views of a player's own captain for the account page and the hold at sea.
 * Never locks or writes.
 */
final class CaptainQuery
{
    public const RECEIPTS = 20;

    private const DYE_LABELS = ['skin' => 'Skin tone', 'hair' => 'Hair', 'coat' => 'Coat', 'sash' => 'Sash'];
    private const FEATURE_LABELS = ['hat' => 'Tricorne', 'beard' => 'Beard', 'queue' => 'Ponytail'];

    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainCatalog $catalog,
        private readonly WorldMap $world,
        private readonly SignalService $signals,
        private readonly SignalRules $factions,
        private readonly MarketRules $rules,
    ) {
    }

    /** @return array{label:string,reputation:int} */
    public function standing(int $userId): array
    {
        $reputation = $this->signals->standing($userId)['reputation'];

        return ['label' => $this->factions->allegiance($reputation), 'reputation' => $reputation];
    }

    /** @return array{hold:object, purse:int, cost:array{hold:object}} */
    public function inventory(int $userId, ?int $captainId): array
    {
        $cargo = $this->store->holdForUser($userId, $captainId);

        return [
            'hold' => (object) $cargo['hold'],
            'purse' => $cargo['purse'] ?? $this->rules->grant(),
            'cost' => ['hold' => (object) $cargo['cost']],
        ];
    }

    /** @return array<string, mixed>|null null when the account has not commissioned a captain */
    public function forUser(int $userId): ?array
    {
        $state = $this->store->snapshot($userId);

        return null === $state ? null : $this->sheet($state);
    }

    /**
     * The same view of one captain of the account, by id. Null for a captain of another account
     * or none (checked before anything else is read), and before the captain's first trade.
     *
     * @return array<string, mixed>|null
     */
    public function forCaptain(int $userId, int $captainId): ?array
    {
        // Quantities, acquisition costs and receipts must describe the same trade, even
        // if another tab buys or transfers cargo while the dialog is opening.
        return $this->store->connection()->transactional(function () use ($userId, $captainId): ?array {
            if (!$this->store->owns($captainId, $userId)) {
                return null;
            }
            $state = $this->store->snapshotOf($captainId);

            return null === $state ? null : $this->sheet($state, $this->store->costs($captainId));
        });
    }

    /**
     * A look in words, with the labels of the game's Customise panel (port/CaptainEditor.vue).
     * Each dye carries the colour the game draws as a swatch beside its name.
     *
     * @param array<string, string|bool> $look
     *
     * @return array{figure: string, dyes: list<array{label: string, name: string, colour: string|null}>, features: list<array{label: string, worn: bool}>}
     */
    public function appearance(array $look): array
    {
        $dyes = [];
        foreach ($this->catalog->dyes() as $slot => $colours) {
            $choice = \is_string($look[$slot] ?? null) ? $look[$slot] : null;
            if (null !== $choice) {
                $dyes[] = ['label' => self::DYE_LABELS[$slot] ?? ucfirst($slot), 'name' => $choice, 'colour' => $colours[$choice] ?? null];
            }
        }
        $features = [];
        foreach (self::FEATURE_LABELS as $toggle => $label) {
            if (\is_bool($look[$toggle] ?? null)) {
                $features[] = ['label' => $label, 'worn' => $look[$toggle]];
            }
        }

        // Looks saved before the second figure have no "female" toggle and are male (docs/captains.md#wardrobe).
        return ['figure' => true === ($look['female'] ?? false) ? 'Female' : 'Male', 'dyes' => $dyes, 'features' => $features];
    }

    /**
     * @param array<string, array<string, int|null>> $costs
     *
     * @return array<string, mixed>
     */
    private function sheet(CaptainState $state, array $costs = []): array
    {
        $economy = $this->catalog->economy();
        $money = static fn (int $minor): string => $economy->currency->format($minor);
        $name = fn (string $id): string => $this->catalog->commodity($id)['name'] ?? $id;
        $itemName = fn (string $id): string => $this->catalog->itemName($id);
        $port = fn (string $id): string => $this->world->settlement($id)['name'] ?? $id;

        $stack = function (string $store, string $id, int $units) use ($costs, $money): array {
            $commodity = $this->catalog->commodity($id);
            $cost = $costs[$store][$id] ?? null;

            return [
                'name' => $commodity['name'] ?? $id,
                'units' => $this->quantity($id, $units),
                'massKg' => $units * ($commodity['unitMassKg'] ?? 0),
                // The dashboard skips the cost query. Only the detail sheet can
                // distinguish an unrecorded price from one we haven't looked up.
                'averagePaid' => isset($costs[$store]) ? $money(intdiv(($cost ?? 0) + intdiv($units, 2), $units)) : null,
                'costRecorded' => null !== $cost,
            ];
        };
        $hold = [];
        foreach ($state->hold as $id => $units) {
            $hold[] = $stack('hold', $id, $units);
        }
        $entrepot = [];
        $slots = 0;
        foreach ($state->entrepot as $id => $units) {
            $entrepot[] = $stack('entrepot', $id, $units);
            $slots += (int) ceil($units / ($this->catalog->commodity($id)['stackLimit'] ?? 1));
        }

        return [
            'name' => $state->name,
            'purse' => $money($state->purseMinor),
            'hull' => ['name' => $itemName($state->activeHull), 'capacityKg' => $this->catalog->cargoCapacityKg($state->activeHull, array_keys($state->items)) - $this->catalog->officers()->spaceKg($state->company)],
            'items' => array_map(fn (array $i): array => [
                'name' => $itemName($i['itemId']),
                'kind' => $economy->isHull($i['itemId']) ? 'Hull' : 'Outfit',
                'active' => $i['itemId'] === $state->activeHull,
                'paid' => $money($i['pricePaidMinor']),
                'acquiredAt' => $i['acquiredAt'],
            ], $this->store->items($state->id)),
            'hold' => $hold,
            'holdMassKg' => $this->catalog->holdMassKg($state->hold),
            'entrepot' => $entrepot,
            'entrepotSlots' => $slots,
            'receipts' => array_map(fn (array $r): array => [
                'at' => $r['createdAt'],
                'action' => $this->action($r['command'], $r['response'], $name, $port, $itemName),
                'silver' => 0 === $r['silverDeltaMinor'] ? '—' : ($r['silverDeltaMinor'] > 0 ? '+' : '−').$money(abs($r['silverDeltaMinor'])),
            ], $this->store->receiptsOf($state->id, null, self::RECEIPTS)),
        ];
    }

    private function companyOrder(string $action, string $officer): string
    {
        $name = $this->catalog->officers()->all[$officer]['name'] ?? $officer;

        return match ($action) {
            'hire' => 'Signed on '.$name,
            'release' => 'Put '.$name.' ashore',
            'fork' => 'Chose a speciality for '.$name,
            default => 'Settled the officers\' wages',
        };
    }

    private function quantity(string $id, int $units): int|string
    {
        return isset($this->catalog->fish()[$id]) ? $units.(1 === $units ? ' crate' : ' crates') : $units;
    }

    /**
     * @param array<string, mixed>     $r
     * @param \Closure(string): string $name
     * @param \Closure(string): string $port
     * @param \Closure(string): string $itemName
     */
    private function action(string $command, array $r, \Closure $name, \Closure $port, \Closure $itemName): string
    {
        $str = static fn (string $k): string => \is_scalar($r[$k] ?? null) ? (string) $r[$k] : '';

        $fish = $str('commodity') ?: 'fresh-fish';

        return match ($command) {
            'create' => 'Captain commissioned',
            'commission' => 'Commissioned captain',
            'wages' => \sprintf('Paid the officers at %s', $port($str('settlementId'))),
            'company' => $this->companyOrder($str('action'), $str('officer')),
            'calling' => match ($str('action')) {
                'take' => 'Took a commission at '.$port($str('settlementId')),
                'choose' => 'Decided about a commission',
                'finish' => 'Finished a commission at '.$port($str('settlementId')),
                'drop' => 'Gave up a commission',
                default => 'Changed traits',
            },
            'admin_stores' => 'Purse or hold changed by an administrator',
            'repair' => \sprintf('Repaired hull from %d to %d at %s', (int) $str('hullBefore'), (int) $str('hullAfter'), $port($str('settlementId'))),
            'kraken_ammo' => 'Opened a powder keg and a crate of round shot for the Kraken hunt',
            'duel_ammo' => isset($r['npc']) ? 'Opened a powder keg and a crate of round shot against an NPC crew' : 'Opened a powder keg and a crate of round shot for a practice duel',
            'kraken_prize' => 'Received a share of the Kraken prize',
            'deposit' => '' !== $str('settlementId') ? 'Deposited to fleet bank at '.$port($str('settlementId')) : 'Deposited to fleet bank',
            'withdraw' => '' !== $str('settlementId') ? 'Withdrew from fleet bank at '.$port($str('settlementId')) : 'Withdrew from fleet bank',
            'market_note' => isset($r['entries'])
                ? \sprintf('Exchanged market notes (%d %s)', (int) $str('entries'), 1 === (int) $str('entries') ? 'port' : 'ports')
                : 'Offered market notes',
            'toll' => match ($str('action')) {
                'cargo' => 'Lost cargo to '.$str('patrol'),
                'pay' => 'Paid pirate toll to '.$str('patrol'),
                default => 'Refused pirate toll from '.$str('patrol'),
            },
            'signal' => \sprintf('%s (%+d reputation)', match ($str('action')) {
                'report' => 'Reported a pirate',
                'inform' => 'Sold a convoy route',
                'warn' => 'Signalled safe passage',
                'menace' => 'Demanded tribute',
                default => 'Faction signal',
            }, (int) $str('change')),
            'fishing' => 'cast' === $str('side')
                ? ('' !== $str('groundName') ? 'Cast nets at '.$str('groundName') : 'Cast nets')
                : 'Hauled '.$this->quantity($fish, (int) $str('units')).' of '.mb_strtolower($name($fish)).('' !== $str('groundName') ? ' at '.$str('groundName') : ''),
            'market' => \sprintf('%s %s %s at %s', 'buy' === $str('side') ? 'Bought' : 'Sold', $this->quantity($str('commodity'), (int) $str('units')), (isset($this->catalog->fish()[$str('commodity')]) ? 'of ' : '').mb_strtolower($name($str('commodity'))), $port($str('settlementId'))),
            'outpost' => \sprintf('Sold %d %s to %s', (int) $str('units'), mb_strtolower($name($str('commodity'))), $str('outpostName')),
            'transfer' => \sprintf('store' === $str('side') ? 'Stored %s %s%s in the entrepôt at %s' : 'Took %s %s%s from the entrepôt at %s', $this->quantity($str('commodity'), (int) $str('units')), isset($this->catalog->fish()[$str('commodity')]) ? 'of ' : '', mb_strtolower($name($str('commodity'))), $port($str('settlementId'))),
            'refit' => \sprintf('Fitted %s at %s', mb_strtolower($itemName($str('itemId'))), $port($str('settlementId'))),
            default => ucfirst($command),
        };
    }
}
