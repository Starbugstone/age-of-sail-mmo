<?php

declare(strict_types=1);

namespace App\Captain;

/** The one Captain JSON shape of the API (docs/api.md#captain). */
final class CaptainView
{
    private function __construct()
    {
    }

    /** @return array<string, mixed> */
    public static function of(CaptainState $s, CaptainCatalog $catalog): array
    {
        return [
            'revision' => $s->revision,
            'name' => $s->name,
            'createdAt' => $s->createdAt->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z'),
            'look' => (object) $s->look,
            'guide' => [
                'enabled' => $s->guideEnabled,
                'oilUnits' => $s->guideOilUnits,
                'storedOilUnits' => $s->guideStoredOilUnits,
                'profitMinor' => $s->guideProfitMinor,
            ],
            'purseMinor' => $s->purseMinor,
            'ship' => [
                'activeHull' => $s->activeHull,
                'owned' => array_keys($s->items),
                'capacityKg' => $catalog->hull($s->activeHull)['cargoCapacityKg'] ?? 0,
                'holdMassKg' => $catalog->holdMassKg($s->hold),
            ],
            'hold' => (object) $s->hold,
            'entrepot' => (object) $s->entrepot,
            'berth' => null === $s->berth ? null : [
                'dockedAt' => $s->berth->dockedAt,
                'originId' => $s->berth->originId,
                'departedAtMs' => $s->berth->departedAtMs,
                'source' => 'client-claim',
            ],
        ];
    }
}
