<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/** Everything the economy rules read and change for one captain. */
final readonly class RuleState
{
    /**
     * @param array<string, int> $hold       whole units per commodity id, positive entries only
     * @param array<string, int> $entrepot   whole units per commodity id, positive entries only
     * @param list<string>       $ownedItems hull and outfit ids
     * @param string|null        $berth      settlement id while docked
     */
    public function __construct(
        public int $purseMinor,
        public array $hold,
        public array $entrepot,
        public string $activeHull,
        public array $ownedItems,
        public GuideCounters $guide,
        public ?string $berth,
    ) {
    }

    public function owns(string $itemId): bool
    {
        return \in_array($itemId, $this->ownedItems, true);
    }

    /**
     * @param array<string, int>|null $hold
     * @param array<string, int>|null $entrepot
     * @param list<string>|null       $ownedItems
     */
    public function with(
        ?int $purseMinor = null,
        ?array $hold = null,
        ?array $entrepot = null,
        ?string $activeHull = null,
        ?array $ownedItems = null,
        ?GuideCounters $guide = null,
    ): self {
        return new self(
            $purseMinor ?? $this->purseMinor,
            $hold ?? $this->hold,
            $entrepot ?? $this->entrepot,
            $activeHull ?? $this->activeHull,
            $ownedItems ?? $this->ownedItems,
            $guide ?? $this->guide,
            $this->berth,
        );
    }

    /**
     * @return array{
     *     purseMinor: int,
     *     hold: array<string, int>,
     *     entrepot: array<string, int>,
     *     activeHull: string,
     *     ownedItems: list<string>,
     *     guide: array{oilUnits: int, profitMinor: int, storedOilUnits: int},
     *     berth: string|null
     * }
     */
    public function toArray(): array
    {
        $hold = $this->hold;
        $entrepot = $this->entrepot;
        ksort($hold);
        ksort($entrepot);

        return [
            'purseMinor' => $this->purseMinor,
            'hold' => $hold,
            'entrepot' => $entrepot,
            'activeHull' => $this->activeHull,
            'ownedItems' => $this->ownedItems,
            'guide' => [
                'oilUnits' => $this->guide->oilUnits,
                'profitMinor' => $this->guide->profitMinor,
                'storedOilUnits' => $this->guide->storedOilUnits,
            ],
            'berth' => $this->berth,
        ];
    }
}
