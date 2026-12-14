<?php

declare(strict_types=1);

namespace App\Market;

use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\ItemGrant;
use App\Economy\Ledger;
use App\Economy\LedgerLine;
use App\Movement\MovementData;
use App\Movement\MovementStore;
use App\World\WorldMap;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-import-type Line from MarketRules
 * @phpstan-import-type Settlement from WorldMap
 *
 * @phpstan-type Order array{commodity:string,side:string,units:int,total:int,epoch:int}
 */
final class MarketService
{
    public const HULL = 'hero-merchant';
    public const LOOK = ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Admiralty', 'sash' => 'Scarlet', 'hat' => true, 'beard' => false, 'queue' => true];

    public function __construct(private readonly CaptainStore $captains, private readonly MovementStore $movement, private readonly MovementData $data, private readonly WorldMap $world, private readonly MarketRules $rules, private readonly ClockInterface $clock, private readonly Ledger $ledger, private readonly PortMarket $market)
    {
    }

    /** @return Settlement */
    private function port(string $id): array
    {
        return $this->world->settlement($id) ?? throw new MarketRefusal('port_unknown', 'Unknown port.', 404);
    }

    /** @return array<string,mixed> */
    public function board(int $userId, ?int $captainId, string $id): array
    {
        $rank = $this->port($id)['rank'];

        return $this->captains->connection()->transactional(function () use ($id, $userId, $captainId, $rank) {
            $captain = null === $captainId ? $this->captains->snapshot($userId) : $this->captains->snapshotOf($captainId);
            $stock = $lines = [];
            foreach ($this->market->listings($id, $rank) as $key => $listing) {
                $stock[$key] = $listing['stock'];
                $lines[$key] = $listing['line'];
            }

            return ['entrepot' => (object) ($captain->entrepot ?? []), 'hold' => (object) ($captain->hold ?? []), 'purse' => $captain->purseMinor ?? $this->rules->grant(), 'stock' => $stock, 'lines' => $lines];
        });
    }

    /** @param Order $order
     * @return array<string,mixed>
     */
    public function trade(int $userId, ?int $captainId, string $id, string $commandId, array $order): array
    {
        $port = $this->port($id);
        $line = $this->rules->lines($id, $port['rank'])[$order['commodity']] ?? throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
        $kind = match ($order['side']) {
            'store','withdraw' => 'transfer','cast','haul' => 'fishing',default => 'market',
        };
        $key = CommandKey::of($commandId, $kind, ['port' => $id, ...$order]);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        for ($attempt = 1;; ++$attempt) {
            try {
                return $db->transactional(fn (): array => $this->execute($userId, $captainId, $port, $line, $key, $order));
            } catch (RetryableException) {
                if ($attempt >= 3) {
                    throw new MarketRefusal('busy', 'Market busy. Retry this order.', 503);
                }
                usleep(random_int(20000, 80000));
            }
        }
    }

    /** @param Settlement $port
     * @param Line  $line
     * @param Order $order
     *
     * @return array<string,mixed>
     */
    private function execute(int $userId, ?int $captainId, array $port, array $line, CommandKey $key, array $order): array
    {
        $db = $this->captains->connection();
        $utc = new \DateTimeZone('UTC');
        $this->captains->seed($userId, self::LOOK, self::HULL, $this->clock->now()->setTimezone($utc));
        // The tab's captain (validated by CaptainPin), else the active one (docs/captains.md#tabs).
        $captain = (null === $captainId ? $this->captains->lockForUser($userId) : $this->captains->lock($captainId, $userId)) ?? throw new \LogicException('Missing captain.');
        $account = $this->captains->account($userId);
        if (null === $account || $account['suspended']) {
            throw new MarketRefusal('account_suspended', 'Account unavailable.', 403);
        }
        $previous = $this->captains->findReceipt($captain['id'], $key->commandId);
        if (null !== $previous) {
            if (!hash_equals($previous['request_hash'], $key->requestHash)) {
                throw new MarketRefusal('idempotency_conflict', 'That order number has been used.');
            }

            return $previous['response'];
        }
        $ship = $this->movement->lock($captain['id']);
        $state = $this->captains->loadLocked($captain, $account['name']);
        $id = $port['id'];
        $commodity = $order['commodity'];
        $now = $this->clock->now()->setTimezone($utc);
        $ms = (int) $now->format('Uv');
        if (null === $ship || $ship['scene_id'] !== $this->data->seaSceneId() || $ship['lease_until_ms'] <= $ms || $ship['epoch'] !== $order['epoch'] || $ship['hull_id'] !== $state->activeHull) {
            throw new MarketRefusal('helm_required', 'Rejoin the ship at this harbour.');
        }
        $pose = $ship['plan']->evaluate(min($ms, $ship['plan_end_ms']));
        $q = $port['quay'];
        $fishing = in_array($order['side'], ['cast', 'haul'], true);
        if (!$fishing && ($ship['anchored'] || 'furled' !== $ship['intent']->sails || $ship['intent']->rowing || $pose->v >= 1852 / 3600 || hypot($pose->x - $q['x'], $pose->z - $q['z']) >= 475)) {
            throw new MarketRefusal('not_at_quay', 'Stop at this harbour with sails furled and oars stowed.');
        }
        if (0 === $state->revision) {
            $grant = $this->rules->grant();
            $initial = new Effects(purseDeltaMinor: $grant, itemsAdded: [new ItemGrant(self::HULL, 0)], receipt: ['startingPurseMinor' => $grant, 'activeHull' => self::HULL], ledger: [LedgerLine::silver($grant, 'grant:start')]);
            $state = $this->apply($state, $initial, CommandKey::of('server:create', 'create', []), 'create', $now)['state'];
        }
        if ($fishing) {
            $rules = $this->data->fishing();
            $cast = $ship['cast_ms'];
            $when = $cast ?? $ms;
            $ground = $this->data->fishingGroundAt($pose, $id, $when);
            if (null === $ground) {
                throw new MarketRefusal('off_bank', 'Move inside a marked fishing ground to fish.');
            }
            $hoveTo = $ship['anchored'] || ('furled' === $ship['intent']->sails && !$ship['intent']->rowing && $pose->v < 1852 / 3600);
            if ('anchor' === $ground['method'] && !$ship['anchored']) {
                throw new MarketRefusal('off_bank', 'Anchor inside the marked fishing ground.');
            }
            if ('hove-to' === $ground['method'] && !$hoveTo) {
                throw new MarketRefusal('not_hove_to', 'Furl sails, stow oars and slow below 1 kn to fish this ground.');
            }
            if ('troll' === $ground['method'] && ($ship['anchored'] || $pose->v < 2 * 1852 / 3600)) {
                throw new MarketRefusal('too_slow', 'Keep sailing at 2 kn or more inside the trolling lane.');
            }
            if ($ground['nightOnly'] && !$this->data->isLampOpen($ground, $when)) {
                throw new MarketRefusal('daylight_only', 'Lamp grounds run from dusk to dawn.');
            }
            $setting = 'cast' === $order['side'];
            if ($setting && (null !== $cast || $ship['fish_ready_ms'] > $ms)) {
                throw new MarketRefusal('net_busy', 'The nets are already out or drying.');
            }
            if (!$setting && (null === $cast || $ms - $cast < $rules['minCastSec'] * 1000)) {
                throw new MarketRefusal('not_ready', 'Let the nets soak for at least one minute.');
            }
            $bout = $this->data->feedingBout($ground, $when);
            $units = $setting ? 0 : $this->data->catchUnits($ground, $ms - $cast, $bout);
            $ready = $setting ? null : $ms + 1000 * $rules['cooldownSec'];
            $db->update('movement_actor', ['cast_ms' => $setting ? $ms : null, 'fish_ready_ms' => $ready], ['id' => $ship['id']]);
            $receipt = [
                'side' => $order['side'],
                'settlementId' => $id,
                'groundId' => $ground['id'],
                'groundName' => $ground['name'],
                'groundKind' => $ground['kind'],
                'bout' => $bout,
                'units' => $units,
                'readyMs' => $ready,
            ];
            $effects = new Effects(cargoDeltas: $setting ? [] : ['hold' => ['fresh-fish' => $units]], receipt: $receipt, ledger: $setting ? [] : [new LedgerLine('hold', 'fresh-fish', $units, 'fishing')]);
            $result = $this->apply($state, $effects, $key, 'fishing', $now);
        } elseif (in_array($order['side'], ['store', 'withdraw'], true)) {
            $delta = 'store' === $order['side'] ? -$order['units'] : $order['units'];
            $effects = new Effects(
                cargoDeltas: ['hold' => [$commodity => $delta], 'entrepot' => [$commodity => -$delta]],
                receipt: ['settlementId' => $id, ...$order],
                ledger: [new LedgerLine('hold', $commodity, $delta, 'entrepot'), new LedgerLine('entrepot', $commodity, -$delta, 'hold')],
            );
            $result = $this->apply($state, $effects, $key, 'transfer', $now);
        } else {
            $listing = $this->market->lock($id, $commodity, $line);
            $stock = $listing['stock'];
            $line = $listing['line'];
            $buy = 'buy' === $order['side'];
            $total = $this->rules->quote($line, $stock, $buy, $order['units']);
            if (null === $total || $total !== $order['total']) {
                throw new MarketRefusal('price_changed', 'Stock or prices changed. Refresh the market.');
            }
            $delta = $buy ? $order['units'] : -$order['units'];
            $silver = $buy ? -$total : $total;
            $counterparty = 'market:'.$id;
            $effects = new Effects(purseDeltaMinor: $silver, cargoDeltas: ['hold' => [$commodity => $delta]], receipt: ['settlementId' => $id, ...$order, 'stockAfter' => $stock - $delta], ledger: [LedgerLine::silver($silver, $counterparty), new LedgerLine('hold', $commodity, $delta, $counterparty)]);
            $result = $this->apply($state, $effects, $key, 'market', $now);
            $db->update('port_stock', ['units' => $stock - $delta, 'price_stock' => $line['priceStock'] ?? $line['target'], 'tick' => $listing['tick'], 'merchant_flow' => $listing['flow'], 'revision' => $listing['revision'] + 1], ['settlement_id' => $id, 'commodity_id' => $commodity]);
        }
        $kg = $this->rules->mass($result['state']->hold);
        $hull = $this->data->hull($state->activeHull);
        if (null === $hull || $kg > $hull->cargoCapacityKg) {
            throw new MarketRefusal('hold_full', 'Insufficient cargo space.');
        }
        $db->update('movement_actor', ['load_permille' => (int) round(1000 * $kg / $hull->cargoCapacityKg)], ['captain_id' => $captain['id']]);

        return $result['receipt'];
    }

    /** @return array{state:CaptainState,receipt:array<string,mixed>} */
    private function apply(CaptainState $state, Effects $effects, CommandKey $key, string $kind, \DateTimeImmutable $now): array
    {
        try {
            $next = $effects->applyTo($state);
        } catch (\DomainException) {
            throw new MarketRefusal('insufficient_balance', 'Check your silver and cargo.');
        }
        $receipt = [...($effects->receipt ?? []), 'commandId' => $key->commandId, 'kind' => $kind, 'appliedAtMs' => (int) $now->format('Uv'), 'revisionAfter' => $next->revision];
        $this->captains->write($state, $next, $effects, $now);
        $receiptId = $this->captains->insertReceipt($state->id, $key, $kind, $receipt, $next->revision, $now);
        $this->ledger->append($state, $receiptId, $effects->ledger, $now);

        return ['state' => $next, 'receipt' => $receipt];
    }
}
