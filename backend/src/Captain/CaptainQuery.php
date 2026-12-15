<?php

declare(strict_types=1);

namespace App\Captain;

use App\Economy\Rules\Cargo;
use App\World\WorldMap;

/**
 * Read-only view of a player's own captain for the account page: purse, ship, hold, entrepôt
 * and the last receipts. Never locks or writes.
 */
final class CaptainQuery
{
    public const RECEIPTS = 20;

    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainCatalog $catalog,
        private readonly WorldMap $world,
    ) {
    }

    /** @return array<string, mixed>|null null when the account has not commissioned a captain */
    public function forUser(int $userId): ?array
    {
        $state = $this->store->snapshot($userId);
        if (null === $state) {
            return null;
        }
        $economy = $this->catalog->economy();
        $money = $economy->currency->format(...);
        $name = fn (string $id): string => $this->catalog->commodity($id)['name'] ?? $id;
        $itemName = fn (string $id): string => $this->catalog->hull($id)['name'] ?? ucfirst(str_replace('-', ' ', $id));
        $port = fn (string $id): string => $this->world->settlement($id)['name'] ?? $id;

        $hold = [];
        foreach ($state->hold as $id => $units) {
            $hold[] = ['name' => $name($id), 'units' => $units, 'massKg' => $units * ($this->catalog->commodity($id)['unitMassKg'] ?? 0)];
        }
        $entrepot = [];
        foreach ($state->entrepot as $id => $units) {
            $entrepot[] = ['name' => $name($id), 'units' => $units];
        }

        return [
            'name' => $state->name,
            'purse' => $money($state->purseMinor),
            'hull' => ['name' => $itemName($state->activeHull), 'capacityKg' => $this->catalog->hull($state->activeHull)['cargoCapacityKg'] ?? 0],
            'items' => array_map(fn (array $i): array => [
                'name' => $itemName($i['itemId']),
                'kind' => $economy->isHull($i['itemId']) ? 'Hull' : 'Outfit',
                'active' => $i['itemId'] === $state->activeHull,
                'acquiredAt' => $i['acquiredAt'],
            ], $this->store->items($state->id)),
            'hold' => $hold,
            'holdMassKg' => $this->catalog->holdMassKg($state->hold),
            'entrepot' => $entrepot,
            'entrepotSlots' => Cargo::occupiedSlots($economy, $state->entrepot),
            'entrepotSlotsTotal' => $economy->entrepotSlots,
            'receipts' => array_map(fn (array $r): array => [
                'at' => $r['createdAt'],
                'action' => self::action($r['command'], $r['response'], $name, $port),
                'silver' => 0 === $r['silverDeltaMinor'] ? '—' : ($r['silverDeltaMinor'] > 0 ? '+' : '−').$money(abs($r['silverDeltaMinor'])),
            ], $this->store->receipts($userId, null, self::RECEIPTS) ?? []),
        ];
    }

    /**
     * @param array<string, mixed>     $r
     * @param \Closure(string): string $name
     * @param \Closure(string): string $port
     */
    private static function action(string $command, array $r, \Closure $name, \Closure $port): string
    {
        $str = static fn (string $k): string => \is_scalar($r[$k] ?? null) ? (string) $r[$k] : '';

        return match ($command) {
            'create' => 'Captain commissioned',
            'fishing' => 'cast' === $str('side')
                ? ('' !== $str('groundName') ? 'Cast nets at '.$str('groundName') : 'Cast nets')
                : 'Hauled '.$str('units').' fresh fish'.('' !== $str('groundName') ? ' at '.$str('groundName') : ''),
            'market' => \sprintf('%s %s %s at %s', 'buy' === $str('side') ? 'Bought' : 'Sold', $str('units'), mb_strtolower($name($str('commodity'))), $port($str('settlementId'))),
            default => ucfirst($command),
        };
    }
}
