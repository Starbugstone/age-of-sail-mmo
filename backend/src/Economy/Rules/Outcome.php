<?php

declare(strict_types=1);

namespace App\Economy\Rules;

final readonly class Outcome
{
    /**
     * @param array<string, int|string|bool> $receipt
     * @param list<LedgerLine>               $ledger
     */
    public function __construct(
        public RuleState $state,
        public array $receipt,
        public array $ledger,
    ) {
    }
}
