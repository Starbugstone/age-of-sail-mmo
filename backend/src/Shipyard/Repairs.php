<?php

declare(strict_types=1);

namespace App\Shipyard;

use App\Calling\CallingRecord;
use App\Captain\CaptainState;
use App\Company\CompanyState;
use App\Company\Officers;
use App\Duel\Rules;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Market\MarketRefusal;
use App\Market\OrderRequest;
use App\Movement\Json;
use App\World\SharedData;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;

/**
 * An owned hull retains its damage independently of the active helm or a change of ship.
 *
 * @phpstan-import-type Order from OrderRequest
 *
 * @phpstan-type Condition array{hullId:string,hull:int,revision:int,pricePerPointMinor:int}
 */
final class Repairs
{
    private readonly int $maximum;
    private readonly int $rescue;
    private readonly int $scarred;
    private readonly int $battered;
    private readonly int $price;

    public function __construct(private readonly Connection $db, string $sharedDataDir, Rules $rules, private readonly Officers $officers)
    {
        $terms = SharedData::json($sharedDataDir.'/ships/repairs.json');
        $this->maximum = Json::int($terms['maxHull'] ?? null);
        $this->rescue = Json::int($terms['rescueHull'] ?? null);
        $this->scarred = Json::int($terms['scarredHull'] ?? null);
        $this->battered = Json::int($terms['batteredHull'] ?? null);
        $this->price = Json::int($terms['pricePerPointMinor'] ?? null);
        if ($this->maximum !== $rules->duel['hull'] || $this->rescue <= 0 || $this->rescue > $this->battered
            || $this->battered >= $this->scarred || $this->scarred >= $this->maximum
            || $this->price <= 0 || $this->price > intdiv(Effects::MAX_BALANCE, $this->maximum)) {
            throw new \LogicException('Invalid shipyard repair settings.');
        }
    }

    /**
     * What others see of a ship: how worn her hull looks, what her captain's stories put on her
     * (docs/stories.md#on-the-ship) and the captain's calling (docs/commissions.md#what-others-see). One read after proximity filtering and the roster cap. Only
     * return an exterior band, and omit an actor who changed ships between the public plan and this read.
     *
     * @param array<int,string> $hulls actor id to visible hull id
     *
     * @return array<int,array{wear?:'scarred'|'battered',dress?:string,calling?:string}>
     */
    public function exterior(array $hulls): array
    {
        if (!$hulls) {
            return [];
        }
        $visible = [];
        foreach ($this->db->iterateAssociative(
            "SELECT m.id, m.hull_id, i.hull_damage >= ? AS battered, s.dress, NULLIF(JSON_VALUE(c.calling, '$.badge'), '') AS badge
             FROM movement_actor m
             LEFT JOIN captain c ON c.id = m.captain_id
             LEFT JOIN captain_ship_item i ON i.captain_id = m.captain_id AND i.item_id = m.hull_id AND i.hull_damage >= ?
             LEFT JOIN captain_story s ON s.captain_id = m.captain_id AND s.dress <> ''
             WHERE m.id IN (?) AND m.guest_key IS NULL AND (i.item_id IS NOT NULL OR s.captain_id IS NOT NULL OR c.calling IS NOT NULL)",
            [$this->maximum - $this->battered, $this->maximum - $this->scarred, array_keys($hulls)],
            [ParameterType::INTEGER, ParameterType::INTEGER, ArrayParameterType::INTEGER],
        ) as $ship) {
            $actor = (int) $ship['id'];
            if ($hulls[$actor] === $ship['hull_id']) {
                $visible[$actor] = (null === $ship['battered'] ? [] : ['wear' => $ship['battered'] ? 'battered' : 'scarred'])
                    + (null === $ship['dress'] ? [] : ['dress' => (string) $ship['dress']])
                    + (null === $ship['badge'] ? [] : ['calling' => (string) $ship['badge']]);
            }
        }

        return $visible;
    }

    /**
     * A starter ship has no item row until its first economy command.
     * Orders already holding the inventory locks need a current read after any wait.
     *
     * @return Condition
     */
    public function condition(?int $captain, string $hullId, bool $locked = false): array
    {
        $item = null === $captain ? null : $this->db->fetchAssociative(
            'SELECT i.hull_damage, i.condition_revision, c.company, c.calling FROM captain c
             LEFT JOIN captain_ship_item i ON i.captain_id = c.id AND i.item_id = ? WHERE c.id = ?'.($locked ? ' FOR UPDATE' : ''),
            [$hullId, $captain],
        );

        return [
            'hullId' => $hullId, 'hull' => $this->maximum - (int) ($item['hull_damage'] ?? 0),
            'revision' => (int) ($item['condition_revision'] ?? 0),
            'pricePerPointMinor' => $this->officers->repairPrice(CompanyState::read($item['company'] ?? null, CallingRecord::read($item['calling'] ?? null)->traits), $this->price),
        ];
    }

    /** Called once on the unresolved to resolved transition, with the actor and duel locked. */
    public function settle(int $actor, string $hullId, int $before, int $surviving): void
    {
        $after = max($this->rescue, $surviving);
        if ($after >= $before) {
            return;
        }
        $changed = $this->db->executeStatement(
            'UPDATE captain_ship_item i JOIN movement_actor m ON m.captain_id = i.captain_id
             SET i.hull_damage = ?, i.condition_revision = i.condition_revision + 1
             WHERE m.id = ? AND i.item_id = ? AND i.hull_damage = ?',
            [$this->maximum - $after, $actor, $hullId, $this->maximum - $before],
        );
        if (1 !== $changed) {
            throw new \UnexpectedValueException('Battle hull changed during the engagement.');
        }
    }

    /**
     * Part of the market transaction. The captain, ship, voyage and inventory are locked.
     *
     * @param Order $order
     */
    public function purchase(CaptainState $captain, string $port, array $order): Effects
    {
        if (!$this->db->isTransactionActive()) {
            throw new \LogicException('A repair and its payment must commit together.');
        }
        $hullId = $captain->activeHull;
        $current = $this->condition($captain->id, $hullId, true);
        $before = $current['hull'];
        $units = $order['units'];
        $price = $this->officers->repairPrice($captain->company, $this->price);
        if (!$captain->owns($hullId) || $order['commodity'] !== $hullId
            || ($order['hullBefore'] ?? null) !== $before || ($order['conditionRevision'] ?? null) !== $current['revision']
            || $units < 1 || $units > $this->maximum - $before || ($order['total'] ?? null) !== $units * $price) {
            throw new MarketRefusal('repair_changed', 'Check the hull and the shipwright’s current price.');
        }
        $total = $units * $price;
        if ($total > $captain->purseMinor) {
            throw new MarketRefusal('insufficient_balance', 'The purse cannot cover these repairs.');
        }
        $after = $before + $units;
        $revision = $current['revision'] + 1;
        $this->db->update('captain_ship_item', ['hull_damage' => $this->maximum - $after, 'condition_revision' => $revision], ['captain_id' => $captain->id, 'item_id' => $hullId]);

        return new Effects(
            purseDeltaMinor: -$total,
            receipt: [
                'settlementId' => $port, 'hullId' => $hullId, 'hullBefore' => $before, 'hullAfter' => $after,
                'conditionRevision' => $revision, 'units' => $units, 'pricePerPointMinor' => $price,
                'total' => $total, 'purseMinor' => $captain->purseMinor - $total,
            ],
            ledger: [LedgerLine::silver(-$total, 'sink:repair')],
        );
    }
}
