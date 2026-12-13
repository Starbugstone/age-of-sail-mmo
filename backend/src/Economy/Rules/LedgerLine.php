<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/** One signed change to one balance. `asset` is `silver` on the purse and a commodity id elsewhere. */
final readonly class LedgerLine
{
    public const PURSE = 'purse';
    public const HOLD = 'hold';
    public const ENTREPOT = 'entrepot';
    public const SILVER = 'silver';

    public function __construct(
        public string $account,
        public string $asset,
        public int $delta,
        public string $counterparty,
    ) {
    }

    /** @return array{account: string, asset: string, delta: int, counterparty: string} */
    public function toArray(): array
    {
        return ['account' => $this->account, 'asset' => $this->asset, 'delta' => $this->delta, 'counterparty' => $this->counterparty];
    }
}
