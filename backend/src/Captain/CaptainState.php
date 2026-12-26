<?php

declare(strict_types=1);

namespace App\Captain;

use App\Calling\CallingRecord;
use App\Company\CompanyState;

/**
 * One captain as the rules see it: a pure value with no database or HTTP types. Money is integer
 * soldi. Item and cargo maps are sorted by id.
 */
final class CaptainState
{
    /**
     * @param array<string, string|bool> $look
     * @param array<string, int>         $items    owned hull and outfit ids => price paid
     * @param array<string, int>         $hold     commodity id => units (> 0)
     * @param array<string, int>         $entrepot commodity id => units (> 0)
     */
    public function __construct(
        public readonly int $id,
        public readonly int $userId,
        public readonly string $name,
        public readonly \DateTimeImmutable $createdAt,
        public readonly int $revision,
        public readonly int $purseMinor,
        public readonly string $activeHull,
        public readonly array $look,
        public readonly bool $guideEnabled,
        public readonly int $guideOilUnits,
        public readonly int $guideStoredOilUnits,
        public readonly int $guideProfitMinor,
        public readonly array $items,
        public readonly array $hold,
        public readonly array $entrepot,
        public readonly CompanyState $company = new CompanyState(),
        public readonly CallingRecord $calling = new CallingRecord(),
    ) {
    }

    /** @return array<string, int> */
    public function cargo(string $store): array
    {
        return match ($store) {
            'hold' => $this->hold,
            'entrepot' => $this->entrepot,
            default => throw new \InvalidArgumentException(\sprintf('Unknown cargo store "%s".', $store)),
        };
    }

    public function withCompany(CompanyState $company): self
    {
        return $company === $this->company ? $this : new self(...[...get_object_vars($this), 'company' => $company]);
    }

    public function owns(string $itemId): bool
    {
        return isset($this->items[$itemId]);
    }
}
