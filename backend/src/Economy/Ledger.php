<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainState;
use Doctrine\DBAL\Connection;

/**
 * Appends ledger_entry rows inside the command transaction. balance_after starts from the
 * captain's balance before the command and adds each line in order, so per captain, account and
 * asset each row's balance_after equals the previous row's plus its delta (invariant 8).
 */
final class Ledger
{
    public function __construct(private readonly Connection $db)
    {
    }

    /** @param list<LedgerLine> $lines */
    public function append(CaptainState $before, int $receiptId, array $lines, \DateTimeImmutable $now): void
    {
        $balances = [];
        foreach ($lines as $line) {
            $key = $line->account.'|'.$line->asset;
            $balances[$key] ??= 'purse' === $line->account ? $before->purseMinor : ($before->cargo($line->account)[$line->asset] ?? 0);
            $balances[$key] += $line->delta;
            if ($balances[$key] < 0 || $balances[$key] > Effects::MAX_BALANCE) {
                throw new \DomainException(\sprintf('Ledger balance of %s would leave its bounds.', $key));
            }
            $this->db->executeStatement(
                'INSERT INTO ledger_entry (captain_id, receipt_id, account, asset, delta, balance_after, counterparty, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [$before->id, $receiptId, $line->account, $line->asset, $line->delta, $balances[$key], $line->counterparty, $now->format('Y-m-d H:i:s')],
            );
        }
    }
}
