<?php

declare(strict_types=1);

namespace App\Economy;

/** One ledger row to write: a signed change of one asset in one account, with who it came from or went to. */
final class LedgerLine
{
    public const ACCOUNTS = ['purse', 'hold', 'entrepot'];
    public const SILVER = 'silver';

    public function __construct(
        public readonly string $account,
        public readonly string $asset,
        public readonly int $delta,
        public readonly string $counterparty,
    ) {
        if (!\in_array($account, self::ACCOUNTS, true)) {
            throw new \InvalidArgumentException(\sprintf('Unknown ledger account "%s".', $account));
        }
        if (('purse' === $account) !== (self::SILVER === $asset)) {
            throw new \InvalidArgumentException('Silver lives in the purse and only silver lives in the purse.');
        }
        if (0 === $delta) {
            throw new \InvalidArgumentException('A ledger line moves something.');
        }
        if ('' === $counterparty || \strlen($counterparty) > 48) {
            throw new \InvalidArgumentException('A ledger line names its counterparty in 1 to 48 bytes.');
        }
    }

    public static function silver(int $delta, string $counterparty): self
    {
        return new self('purse', self::SILVER, $delta, $counterparty);
    }
}
