<?php

declare(strict_types=1);

namespace App\Captain;

/**
 * Read-only view of a player's own captain for the account page: purse, ship, hold, entrepôt,
 * the interim berth and the last receipts. Never locks or writes.
 */
final class CaptainQuery
{
    public const RECEIPTS = 20;

    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainCatalog $catalog,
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
        $settlement = fn (?string $id): ?string => null === $id ? null : ($this->catalog->settlement($id)['name'] ?? (BerthClaim::SPAWN === $id ? 'the open sea' : $id));

        $hold = [];
        foreach ($state->hold as $id => $units) {
            $hold[] = ['name' => $name($id), 'units' => $units, 'massKg' => $units * ($this->catalog->commodity($id)['unitMassKg'] ?? 0)];
        }
        $entrepot = [];
        foreach ($state->entrepot as $id => $units) {
            $entrepot[] = ['name' => $name($id), 'units' => $units];
        }
        $berth = $state->berth;

        return [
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
            'entrepotSlots' => \App\Economy\Rules\Cargo::occupiedSlots($economy, $state->entrepot),
            'entrepotSlotsTotal' => $economy->entrepotSlots,
            'berth' => null === $berth ? null : [
                'dockedAt' => $settlement($berth->dockedAt),
                'origin' => $settlement($berth->originId),
                'departedAt' => (new \DateTimeImmutable('@'.intdiv($berth->departedAtMs, 1000)))->setTimezone(new \DateTimeZone('UTC')),
            ],
            'receipts' => array_map(fn (array $r): array => [
                'at' => $r['createdAt'],
                'action' => self::action($r['command'], $r['response'], $name, $itemName, $settlement),
                'silver' => 0 === $r['silverDeltaMinor'] ? '—' : ($r['silverDeltaMinor'] > 0 ? '+' : '−').$money(abs($r['silverDeltaMinor'])),
            ], $this->store->receipts($userId, null, self::RECEIPTS) ?? []),
        ];
    }

    /**
     * @param array<string, mixed>       $r
     * @param \Closure(string): string   $name
     * @param \Closure(string): string   $itemName
     * @param \Closure(?string): ?string $settlement
     */
    private static function action(string $command, array $r, \Closure $name, \Closure $itemName, \Closure $settlement): string
    {
        $str = static fn (string $k): string => \is_scalar($r[$k] ?? null) ? (string) $r[$k] : '';

        return match ($command) {
            'create' => 'Captain commissioned',
            'trade' => \sprintf('%s %s %s at %s', 'buy' === $str('side') ? 'Bought' : 'Sold', $str('quantity'), mb_strtolower($name($str('commodityId'))), $settlement($str('settlementId'))),
            'transfer' => \sprintf('%s %s %s', 'deposit' === $str('direction') ? 'Stored' : 'Loaded', $str('quantity'), mb_strtolower($name($str('commodityId')))),
            'yard' => \sprintf('%s %s at %s', true === ($r['purchased'] ?? null) ? 'Bought' : 'Switched to', $itemName($str('itemId')), $settlement($str('settlementId'))),
            default => ucfirst($command),
        };
    }
}
