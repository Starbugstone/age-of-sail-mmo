<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainQuery;
use Doctrine\DBAL\Connection;

final class FleetBank
{
    /** @var non-empty-list<int> Cost of the 2nd, 3rd ... captain; the last entry repeats. */
    public readonly array $costs;
    public readonly int $feeBp;
    public readonly int $portRank;

    public function __construct(private readonly Connection $db, string $sharedDataDir)
    {
        $rules = json_decode((string) file_get_contents($sharedDataDir.'/economy/bank.json'), true, 8, \JSON_THROW_ON_ERROR);
        $costs = $rules['commissionCostMinor'];
        $this->feeBp = $rules['withdrawFeeBp'];
        $this->portRank = $rules['portRank'];
        if (!\is_array($costs) || [] === $costs || !array_is_list($costs) || $this->feeBp < 0 || $this->feeBp > 10000) {
            throw new \LogicException('Invalid bank rules.');
        }
        $previous = 0;
        foreach ($costs as $cost) {
            if (!\is_int($cost) || $cost < $previous || $cost < 1 || $cost > Effects::MAX_BALANCE) {
                throw new \LogicException('Commission costs must be positive and never decrease.');
            }
            $previous = $cost;
        }
        $this->costs = $costs;
    }

    /** What the next captain costs when the account already holds $held captains. The admiral is free. */
    public function costFor(int $held): int
    {
        return $held < 1 ? 0 : $this->costs[min($held, \count($this->costs)) - 1];
    }

    public function fee(int $amount): int
    {
        return intdiv($amount * $this->feeBp + 9999, 10000);
    }

    public function balance(int $user): int
    {
        return (int) $this->db->fetchOne('SELECT balance_minor FROM fleet_bank WHERE user_id = ?', [$user]);
    }

    public function lock(int $user): int
    {
        $this->db->executeStatement('INSERT INTO fleet_bank (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id = user_id', [$user]);

        return (int) $this->db->fetchOne('SELECT balance_minor FROM fleet_bank WHERE user_id = ? FOR UPDATE', [$user]);
    }

    /** One line per transfer or sink, under lock in the receipt transaction. */
    public function post(int $user, int $receipt, int $delta, string $counterparty): void
    {
        $this->db->executeStatement('UPDATE fleet_bank SET balance_minor = balance_minor + ?, revision = revision + 1 WHERE user_id = ?', [$delta, $user]);
        $this->db->executeStatement('INSERT INTO fleet_bank_entry (user_id, revision, receipt_id, counterparty, delta, balance_after)
            SELECT user_id, revision, ?, ?, ?, balance_minor FROM fleet_bank WHERE user_id = ?', [$receipt, $counterparty, $delta, $user]);
    }

    /** @return array<string,mixed> */
    public function statement(int $user, ?int $captain, CaptainQuery $query): array
    {
        return $this->db->transactional(fn () => [
            'balanceMinor' => $this->balance($user),
            'purseMinor' => $query->inventory($user, $captain)['purse'],
            'withdrawFeeBp' => $this->feeBp,
            'recent' => $this->recent($user),
        ]);
    }

    /** @return list<array<string,mixed>> */
    private function recent(int $user): array
    {
        return $this->db->fetchAllAssociative('SELECT b.counterparty, b.delta, r.created_at, COALESCE(c.name, u.display_name) AS captain
            FROM fleet_bank_entry b JOIN action_receipt r ON r.id = b.receipt_id JOIN captain c ON c.id = r.captain_id
            JOIN user_account u ON u.id = b.user_id WHERE b.user_id = ? ORDER BY b.revision DESC LIMIT 8', [$user]);
    }
}
