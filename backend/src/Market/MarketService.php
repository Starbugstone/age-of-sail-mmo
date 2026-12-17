<?php

declare(strict_types=1);

namespace App\Market;

use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Economy\CommandInput;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\FleetBank;
use App\Economy\ItemGrant;
use App\Economy\Ledger;
use App\Economy\LedgerLine;
use App\Movement\MovementData;
use App\Movement\MovementStore;
use App\Movement\Pose;
use App\Movement\VoyageStore;
use App\Shipyard\Refits;
use App\World\WorldMap;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-import-type Line from MarketRules
 * @phpstan-import-type Band from MarketRules
 * @phpstan-import-type MovementRow from MovementStore
 * @phpstan-import-type Settlement from WorldMap
 * @phpstan-import-type Order from OrderRequest
 * @phpstan-import-type Candidate from MarketLeads
 * @phpstan-import-type Destinations from MarketIndex
 */
final class MarketService
{
    public const HULL = 'hero-merchant';
    public const LOOK = ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Admiralty', 'sash' => 'Scarlet', 'hat' => true, 'beard' => false, 'queue' => true];

    public function __construct(private readonly CaptainStore $captains, private readonly MovementStore $movement, private readonly MovementData $data, private readonly WorldMap $world, private readonly MarketRules $rules, private readonly ClockInterface $clock, private readonly Ledger $ledger, private readonly PortMarket $market, private readonly MarketIndex $index, private readonly Refits $refits, private readonly MarketMoves $moves, private readonly MarketLeads $leads, private readonly FleetBank $bank, private readonly VoyageStore $voyages, private readonly MarketBook $book, private readonly \App\Settings\GameSettings $settings)
    {
    }

    /** @return Settlement */
    private function port(string $id): array
    {
        return $this->world->settlement($id) ?? throw new MarketRefusal('port_unknown', 'Unknown port.', 404);
    }

    private function requireCommodity(string $commodity): void
    {
        if (null === CommandInput::catalogId($commodity) || !$this->rules->known($commodity)) {
            throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
        }
    }

    /**
     * @param non-empty-list<string>|null $ports
     *
     * @return list<array<string,mixed>>
     */
    public function productFor(int $user, ?int $captain, string $good, ?array $ports = null): array
    {
        if (!$this->settings->marketFog()) {
            return null === $ports ? $this->surveyOffers($good) : $this->offers($good, $ports);
        }
        $this->requireCommodity($good);
        $entries = $this->book->entries($user);
        $captain ??= $this->captains->activeId($user);
        $local = null === $captain ? null : ($this->movement->findCaptains([$captain])[$captain]['town_walk']['port'] ?? null);
        $offers = [];
        foreach ($ports ?? array_keys($entries) as $id) {
            $entry = $entries[$id] ?? null;
            $quote = $entry['snapshot'][$good]['quote'] ?? null;
            if ($id === $local && $this->canInspect($captain, $this->port($id))) {
                $listing = $this->market->listings($id, $this->port($id)['rank'])[$good] ?? null;
                if (null !== $listing) {
                    $offers[] = ['port' => $id, ...$this->rules->publicQuote($listing['line'], $listing['stock']), ...$this->stamp(null)];
                }
            } elseif (null !== $quote && null !== $entry) {
                $offers[] = ['port' => $id, ...$quote, ...$this->stamp($entry)];
            }
        }

        return $offers;
    }

    /**
     * @param array{observedAt:int,source:string}|null $entry
     *
     * @return array{observedAt:int,source:string,serverTimeMs:int}
     */
    private function stamp(?array $entry): array
    {
        $now = (int) $this->clock->now()->format('Uv');

        return ['observedAt' => $entry['observedAt'] ?? $now, 'source' => $entry['source'] ?? 'docked', 'serverTimeMs' => $now];
    }

    /** @return list<array{port:string,buy:int,sell:int,stockBand:Band,roomBand:Band}> */
    public function surveyOffers(string $commodity): array
    {
        $this->requireCommodity($commodity);
        $offers = [];
        foreach ($this->index->destinations()['goods'][$commodity] ?? [] as [$port, , , , $target, $value, $flow, $swing, $basis]) {
            $line = ['target' => $target, 'value' => $value, 'flow' => $flow, 'swing' => $swing];
            $offers[] = ['port' => $port, ...$this->rules->publicQuote($line, $basis)];
        }

        return $offers;
    }

    /**
     * @param non-empty-list<string> $ports
     *
     * @return list<array{port:string,buy:int,sell:int,stockBand:Band,roomBand:Band}>
     */
    public function offers(string $commodity, array $ports): array
    {
        $this->requireCommodity($commodity);
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());
        $ranks = [];
        foreach ($ports as $id) {
            $rank = $this->port($id)['rank'];
            if (isset($this->rules->lines($id, $rank, $tick)[$commodity])) {
                $ranks[$id] = $rank;
            }
        }
        $offers = [];
        foreach ($this->market->product($commodity, $ranks) as $port => $listing) {
            $offers[] = ['port' => $port, ...$this->rules->publicQuote($listing['line'], $listing['stock'])];
        }

        return $offers;
    }

    /**
     * @param MovementRow $ship
     * @param Settlement  $port
     */
    private function atQuay(array $ship, Pose $pose, array $port): bool
    {
        $q = $port['quay'];

        return !$ship['anchored'] && 'furled' === $ship['intent']->sails && !$ship['intent']->rowing
            && $pose->v < 1852 / 3600 && hypot($pose->x - $q['x'], $pose->z - $q['z']) < 475;
    }

    /** @param Settlement $port */
    private function canInspect(?int $captainId, array $port): bool
    {
        if (null === $captainId) {
            return false;
        }
        // A read must never take the helm or advance an offline voyage.
        $ship = $this->movement->findCaptains([$captainId])[$captainId] ?? null;
        $ms = (int) $this->clock->now()->format('Uv');

        return null !== $ship && $ship['scene_id'] === $this->data->seaSceneId() && $ship['lease_until_ms'] > $ms
            && $this->atQuay($ship, $ship['plan']->evaluate(min($ms, $ship['plan_end_ms'])), $port);
    }

    /** @return array<string,mixed> */
    public function board(int $userId, ?int $captainId, string $id): array
    {
        $port = $this->port($id);

        $fog = $this->settings->marketFog();
        $index = $fog ? null : $this->index->snapshot();
        $board = $this->captains->connection()->transactional(function () use ($id, $userId, $captainId, $port, $fog) {
            $captainId ??= $this->captains->activeId($userId);
            $captain = null === $captainId ? null : $this->captains->snapshotOf($captainId);
            $local = $this->canInspect($captainId, $port);
            $stock = $lines = $quotes = [];
            $entry = $fog && !$local ? ($this->book->entries($userId, $id)[$id] ?? null) : null;
            $stamp = $fog && ($local || null !== $entry) ? $this->stamp($entry) : [];
            if ($fog && !$local) {
                foreach ($entry['snapshot'] ?? [] as $key => $item) {
                    $quotes[$key] = [...$item['quote'], ...$stamp];
                }
            }
            foreach ($fog && !$local ? [] : $this->market->listings($id, $port['rank']) as $key => $listing) {
                if ($local) {
                    $stock[$key] = $listing['stock'];
                    $lines[$key] = [...$listing['line'], ...$stamp];
                } else {
                    $quotes[$key] = $this->rules->publicQuote($listing['line'], $listing['stock']);
                }
            }
            $cost = null === $captain ? ['hold' => [], 'entrepot' => []] : $this->captains->costs($captain->id);

            return [
                ...($fog ? ['marketFog' => true, ...$stamp] : []),
                'refits' => Refits::names(Refits::of($captain)),
                'entrepot' => (object) ($captain->entrepot ?? []), 'hold' => (object) ($captain->hold ?? []), 'purse' => $captain->purseMinor ?? $this->captains->startingGrant($userId, $captainId, $this->rules->grant()), 'stock' => (object) $stock,
                ...($local ? ['lines' => $lines] : ['quotes' => $quotes]),
                'cost' => ['hold' => (object) $cost['hold'], 'entrepot' => (object) $cost['entrepot']],
            ];
        });

        if (null === $index) {
            return [...$board, 'news' => [], 'events' => []];
        }

        // Regional events in force here, so the board can say why a price moved (docs/economy.md#regional-market-events).
        $region = $this->rules->events()->region($id);
        $events = null === $region ? [] : array_values(array_filter($this->moves->events($this->clock->now(), $region, 0), static fn (array $e): bool => $e['active']));

        return [...$board, 'index' => ['tick' => $index['tick'], 'goods' => $index['goods']], 'news' => $this->index->news($index, $id), 'events' => $events];
    }

    /**
     * Trade leads at this port for the tab's captain (docs/api.md#trade-leads): for each good listed
     * here, the best buyers for what the captain could buy now (Max buy: purse, free hold, live
     * stock), and for each good in the hold, the best buyers for that stack at its recorded cost.
     * Read-only: the local side is live, destinations come from this tick's cached survey.
     *
     * @return array{port:string,tick:int,surveyedAtMs:int,serverTimeMs:int,limits:array<string,int>,buy:object,held:object}
     */
    public function leads(int $userId, ?int $captainId, string $id): array
    {
        $port = $this->port($id);
        $entries = $this->settings->marketFog() ? $this->book->entries($userId) : null;
        $survey = null === $entries ? $this->index->destinations() : ['tick' => $this->rules->tick($this->clock->now()->getTimestamp()), 'goods' => []];
        if (null !== $entries) {
            $towns = array_column($this->world->region()['settlements'], null, 'id');
            foreach ($entries as $dest => $entry) {
                $town = $towns[$dest];
                foreach ($entry['snapshot'] as $good => ['listing' => $item]) {
                    $line = $item['line'];
                    $survey['goods'][$good][] = [$dest, $town['rank'], $town['pos']['x'], $town['pos']['z'], $line['target'], $line['value'], $line['flow'], $line['swing'], $item['stock']];
                }
            }
        }
        [$listings, $captain, $costs] = $this->captains->connection()->transactional(function () use ($id, $userId, $captainId, $port, $entries): array {
            $captainId ??= $this->captains->activeId($userId);
            $captain = null === $captainId ? null : $this->captains->snapshotOf($captainId);

            $listings = null === $entries || $this->canInspect($captainId, $port)
                ? $this->market->listings($id, $port['rank'])
                : array_map(static fn (array $item) => $item['listing'], $entries[$id]['snapshot'] ?? []);

            return [$listings, $captain, null === $captain ? ['hold' => []] : $this->captains->costs($captain->id)];
        });
        $hold = $captain->hold ?? [];
        $purse = $captain->purseMinor ?? $this->captains->startingGrant($userId, $captainId, $this->rules->grant());
        // The hold check of an order (execute()): the active hull's capacity, before the first order the starter hull's.
        $hull = $this->data->hull($captain->activeHull ?? self::HULL) ?? throw new \LogicException('Unknown hull.');
        $freeKg = $hull->cargoCapacityKg - $this->rules->mass($hold);
        $buy = $held = [];
        foreach ($listings as $good => $listing) {
            // Max buy, as lotLimits() in markets.ts: what the purse affords within the free hold and the stock.
            $space = max(0, (int) floor($freeKg / $this->rules->unitMassKg($good)));
            $origin = ['kind' => 'buy', 'listing' => ['line' => $listing['line'], 'stock' => $listing['stock']], 'cap' => $this->leads->affordable($listing['line'], $listing['stock'], $purse, $space)];
            $buy[$good] = $this->leads->bestBuyers($origin, $this->candidates($survey, $good, $port));
        }
        foreach ($hold as $good => $units) {
            if ($units > 0) {
                $held[$good] = $this->leads->bestBuyers(['kind' => 'held', 'units' => $units, 'cost' => $costs['hold'][$good] ?? null], $this->candidates($survey, $good, $port));
            }
        }

        if (null !== $entries) {
            $stamp = fn (array $buyer): array => [...$buyer, ...$this->stamp($entries[$buyer['port']])];
            foreach ($buy as $good => $buyers) {
                $buy[$good] = array_map($stamp, $buyers);
            }
            foreach ($held as $good => $buyers) {
                $held[$good] = array_map($stamp, $buyers);
            }
        }

        return [
            'port' => $id, 'tick' => $survey['tick'], 'surveyedAtMs' => $this->rules->tickStartMs($survey['tick']),
            'serverTimeMs' => (int) $this->clock->now()->format('Uv'), 'limits' => $this->leads->limits(),
            'buy' => (object) $buy, 'held' => (object) $held,
        ];
    }

    /**
     * Every other town listing this good within range of this town (settlement positions, as townKm
     * in leads.ts), with its surveyed line and stock.
     *
     * @param Destinations $survey
     * @param Settlement   $here
     *
     * @return list<Candidate>
     */
    private function candidates(array $survey, string $good, array $here): array
    {
        $range = $this->leads->limits()['rangeKm'];
        $out = [];
        foreach ($survey['goods'][$good] ?? [] as [$port, , $x, $z, $target, $value, $flow, $swing, $basis]) {
            if ($port === $here['id']) {
                continue;
            }
            $km = MarketLeads::km($here['pos']['x'], $here['pos']['z'], $x, $z);
            if ($km <= $range) {
                $out[] = ['port' => $port, 'km' => $km, 'listing' => ['line' => ['target' => $target, 'value' => $value, 'flow' => $flow, 'swing' => $swing], 'stock' => $basis]];
            }
        }

        return $out;
    }

    /** @param Order $order
     * @return array<string,mixed>
     */
    public function trade(int $userId, ?int $captainId, string $id, string $commandId, array $order): array
    {
        $port = $this->port($id);
        if ('refit' === $order['side']) {
            if (1 !== $order['units'] || !Refits::known($order['commodity'])) {
                throw new MarketRefusal('unknown_refit', 'Order one shipyard refit.', 422);
            }
        } elseif (!$this->rules->known($order['commodity'])) {
            throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
        }
        $kind = match ($order['side']) {
            'refit' => 'refit',
            'store','withdraw' => 'transfer','cast','haul' => 'fishing',default => 'market',
        };
        // Cargo moves to and from the entrepôt anywhere; only goods the town trades can be bought or sold.
        $listed = isset($this->rules->lines($id, $port['rank'], $this->rules->tick($this->clock->now()->getTimestamp()))[$order['commodity']]);
        if ('market' === $kind && !$listed) {
            throw new MarketRefusal('not_traded', $port['name'].' does not trade '.$this->rules->name($order['commodity']).'.', 409);
        }
        $key = CommandKey::of($commandId, $kind, ['port' => $id, ...$order]);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        for ($attempt = 1;; ++$attempt) {
            try {
                return $db->transactional(fn (): array => $this->execute($userId, $captainId, $port, $listed, $key, $order));
            } catch (RetryableException) {
                if ($attempt >= 3) {
                    throw new MarketRefusal('busy', 'Market busy. Retry this order.', 503);
                }
                usleep(random_int(20000, 80000));
            }
        }
    }

    /** @param Settlement $port
     * @param bool  $listed whether the town trades the commodity (false for a transfer or a catch elsewhere)
     * @param Order $order
     *
     * @return array<string,mixed>
     */
    private function execute(int $userId, ?int $captainId, array $port, bool $listed, CommandKey $key, array $order): array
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
        $fishing = in_array($order['side'], ['cast', 'haul'], true);
        if (!$fishing && !$this->atQuay($ship, $pose, $port)) {
            throw new MarketRefusal('not_at_quay', 'Stop at this harbour with sails furled and oars stowed.');
        }
        if ('refit' === $order['side'] && ($ship['town_walk']['port'] ?? null) !== $id) {
            throw new MarketRefusal('dock_required', 'Dock here before fitting equipment.');
        }
        $state = $this->commission($state, $now);
        if ('refit' === $order['side']) {
            $effects = $this->refits->purchase($state, $id, $commodity, $order['total'] ?? 0);
            $result = $this->apply($state, $effects, $key, 'refit', $now);
            $db->update('movement_actor', ['refits' => Refits::of($result['state'])], ['id' => $ship['id']]);

            return $result['receipt'];
        }
        $costs = $this->captains->costs($state->id);
        if ($fishing) {
            $rules = $this->data->fishing();
            $cast = $ship['cast_ms'];
            $when = $cast ?? $ms;
            $ground = $this->data->fishingGroundAt($pose, $id, $when);
            if (null === $ground) {
                throw new MarketRefusal('off_bank', 'Move inside a marked fishing ground to fish.');
            }
            if (null !== $cast && ($ship['cast_ground'] ?? null) !== $ground['id']) {
                throw new MarketRefusal('off_bank', 'The ship left the original ground. Set the nets again.');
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
            $db->update('movement_actor', ['cast_ms' => $setting ? $ms : null, 'cast_ground' => $setting ? $ground['id'] : null, 'fish_ready_ms' => $ready], ['id' => $ship['id']]);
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
            $held = $state->hold['fresh-fish'] ?? 0;
            $basis = [['hold', 'fresh-fish', CostBasis::after($costs['hold']['fresh-fish'] ?? null, $held, $units, 0)]];
        } elseif (in_array($order['side'], ['store', 'withdraw'], true)) {
            $delta = 'store' === $order['side'] ? -$order['units'] : $order['units'];
            $effects = new Effects(
                cargoDeltas: ['hold' => [$commodity => $delta], 'entrepot' => [$commodity => -$delta]],
                receipt: ['settlementId' => $id, ...$order],
                ledger: [new LedgerLine('hold', $commodity, $delta, 'entrepot'), new LedgerLine('entrepot', $commodity, -$delta, 'hold')],
            );
            $result = $this->apply($state, $effects, $key, 'transfer', $now);
            [$from, $to] = 'store' === $order['side'] ? ['hold', 'entrepot'] : ['entrepot', 'hold'];
            $held = $state->cargo($from)[$commodity] ?? 0;
            $moved = CostBasis::share($costs[$from][$commodity] ?? null, $held, $order['units']);
            $basis = [
                [$from, $commodity, CostBasis::after($costs[$from][$commodity] ?? null, $held, -$order['units'])],
                [$to, $commodity, CostBasis::after($costs[$to][$commodity] ?? null, $state->cargo($to)[$commodity] ?? 0, $order['units'], $moved)],
            ];
        } else {
            if (!$listed) {
                throw new \LogicException('A market order needs a listed line.');
            }
            // The line in force when the row is locked, so an event ramp crossing a tick boundary between the check and the lock prices on the current half hour.
            $listing = $this->market->lock($id, $port['rank'], $commodity);
            $stock = $listing['stock'];
            $line = $listing['line'];
            $buy = 'buy' === $order['side'];
            $total = $this->rules->quote($line, $stock, $buy, $order['units']);
            if (null === $total) {
                // Never fill fewer units than asked: say how many the quay can take now.
                $available = max(0, $buy ? $stock : 2 * $line['target'] - $stock);
                throw new MarketRefusal('price_changed', ($buy ? 'Only '.$available.' left to buy.' : 'The market can take only '.$available.' more.').' Check the new quote.', extra: ['available' => $available]);
            }
            // A limit order: any better total fills, a worse one only up to the limit the captain sent.
            $limit = $buy ? $order['maxTotal'] ?? 0 : $order['minTotal'] ?? \PHP_INT_MAX;
            if ($buy ? $total > $limit : $total < $limit) {
                throw new MarketRefusal('price_changed', 'The price moved beyond your limit. Check the new quote.', extra: ['units' => $order['units'], 'total' => $total, ($buy ? 'maxTotal' : 'minTotal') => $this->rules->limit($total, $buy)]);
            }
            $delta = $buy ? $order['units'] : -$order['units'];
            $silver = $buy ? -$total : $total;
            $counterparty = 'market:'.$id;
            $effects = new Effects(purseDeltaMinor: $silver, cargoDeltas: ['hold' => [$commodity => $delta]], receipt: ['settlementId' => $id, ...$order, 'total' => $total, 'stockAfter' => $stock - $delta], ledger: [LedgerLine::silver($silver, $counterparty), new LedgerLine('hold', $commodity, $delta, $counterparty)]);
            $result = $this->apply($state, $effects, $key, 'market', $now);
            $this->moves->recordOrder($state->id, $result['receiptId'], $id, $commodity, $order['side'], $order['units'], $total, $line, $stock, $stock - $delta, $now);
            $basis = [['hold', $commodity, CostBasis::after($costs['hold'][$commodity] ?? null, $state->hold[$commodity] ?? 0, $delta, $buy ? $total : 0)]];
            // merchant_flow holds the merchant units inside this stock, so a later read recovers only
            // the balance and adds the merchant units of its own moment (PortMarket::project).
            // price_stock is no longer read; it keeps the live stock so a rolled-back release resumes from it.
            $db->update('port_stock', ['units' => $stock - $delta, 'price_stock' => $stock - $delta, 'tick' => $listing['tick'], 'merchant_flow' => $listing['merchant'], 'revision' => $listing['revision'] + 1], ['settlement_id' => $id, 'commodity_id' => $commodity]);
        }
        foreach ($basis as [$store, $good, $cost]) {
            if (($result['state']->cargo($store)[$good] ?? 0) > 0) {
                $this->captains->setCost($state->id, $store, $good, $cost);
            }
        }
        $this->updateLoad($result['state']);

        return $result['receipt'];
    }

    /** @return array<string,mixed> */
    public function bank(int $user, ?int $captainId, string $side, string $commandId, int $amount, int $epoch): array
    {
        if (!\in_array($side, ['deposit', 'withdraw'], true) || $amount <= 0 || $amount > Effects::MAX_BALANCE) {
            throw new MarketRefusal('invalid_amount', 'Enter a positive amount.', 422);
        }
        $key = CommandKey::of($commandId, $side, ['amountMinor' => $amount, 'epoch' => $epoch]);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            return $db->transactional(function () use ($user, $captainId, $side, $key, $amount, $epoch): array {
                $balance = $this->bank->lock($user);
                $id = $captainId ?? $this->captains->activeId($user);
                $captain = null === $id ? null : $this->captains->lock($id, $user);
                $account = $this->captains->account($user);
                if (null === $captain || null === $account || $account['suspended']) {
                    throw new MarketRefusal('captain_unknown', 'Captain unavailable.', 403);
                }
                $previous = $this->captains->findReceipt($id, $key->commandId);
                if (null !== $previous) {
                    if (!hash_equals($previous['request_hash'], $key->requestHash)) {
                        throw new MarketRefusal('idempotency_conflict', 'That command id has been used.');
                    }

                    return $previous['response'];
                }
                $ship = $this->movement->lock($id);
                $voyage = null === $ship ? null : $this->voyages->lock($ship['id']);
                $now = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
                $ms = (int) $now->format('Uv');
                if (null === $ship || $ship['epoch'] !== $epoch || $ship['lease_until_ms'] <= $ms || $ship['scene_id'] !== $this->data->seaSceneId() || null !== $ship['removed_at_ms'] || VoyageStore::SAILING === ($voyage['status'] ?? null)) {
                    throw new MarketRefusal('helm_required', 'Rejoin the ship and end any voyage.');
                }
                $port = $ship['town_walk']['port'] ?? null;
                if (!\is_string($port) || !$this->atQuay($ship, $ship['plan']->evaluate(min($ms, $ship['plan_end_ms'])), $this->port($port))) {
                    throw new MarketRefusal('dock_required', 'Dock before banking.');
                }
                if ($this->port($port)['rank'] !== $this->bank->portRank) {
                    throw new MarketRefusal('no_bank', 'This town has no bank.');
                }
                $state = $this->commission($this->captains->loadLocked($captain, $account['name']), $now);
                $delta = 'withdraw' === $side ? $amount : -$amount;
                $fee = 'withdraw' === $side ? $this->bank->fee($amount) : 0;
                $after = $balance - $delta - $fee;
                if ($after < 0 || $after > Effects::MAX_BALANCE) {
                    throw new MarketRefusal('bank_balance', 'Check the bank balance including the fee.');
                }
                $effects = new Effects(purseDeltaMinor: $delta, receipt: ['settlementId' => $port, 'amountMinor' => $amount, 'feeMinor' => $fee, 'balanceMinor' => $after, 'purseMinor' => $state->purseMinor + $delta], ledger: [LedgerLine::silver($delta, 'bank')]);
                $result = $this->apply($state, $effects, $key, $side, $now);
                $this->bank->post($user, $result['receiptId'], -$delta, 'purse');
                if ($fee > 0) {
                    $this->bank->post($user, $result['receiptId'], -$fee, 'sink:fee');
                }

                return $result['receipt'];
            });
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'Bank busy. Retry this command.', 503);
        }
    }

    public function commission(CaptainState $state, \DateTimeImmutable $now): CaptainState
    {
        if (0 !== $state->revision) {
            return $state;
        }
        $grant = $this->captains->startingGrant($state->userId, $state->id, $this->rules->grant());
        $initial = new Effects(purseDeltaMinor: $grant, itemsAdded: [new ItemGrant(self::HULL, 0)], receipt: ['startingPurseMinor' => $grant, 'activeHull' => self::HULL], ledger: $grant > 0 ? [LedgerLine::silver($grant, 'grant:start')] : []);

        return $this->apply($state, $initial, CommandKey::of('server:create', 'create', []), 'create', $now)['state'];
    }

    private function updateLoad(CaptainState $state): void
    {
        $kg = $this->rules->mass($state->hold);
        $hull = $this->data->hull($state->activeHull);
        if (null === $hull || $kg > $hull->cargoCapacityKg) {
            throw new MarketRefusal('hold_full', 'Insufficient cargo space.');
        }
        $this->captains->connection()->update('movement_actor', ['load_permille' => (int) round(1000 * $kg / $hull->cargoCapacityKg)], ['captain_id' => $state->id]);
    }

    /** Caller holds the captain and inventory locks.
     * @return array<string,mixed>
     */
    public function settleToll(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): array
    {
        $costs = $this->captains->costs($state->id);
        $result = $this->apply($state, $effects, $key, 'toll', $now);
        if ($effects->cargoDeltas) {
            $this->updateLoad($result['state']);
        }
        foreach ($effects->cargoDeltas['hold'] ?? [] as $id => $delta) {
            $this->captains->setCost($state->id, 'hold', $id, CostBasis::after($costs['hold'][$id] ?? null, $state->hold[$id], $delta));
        }

        return $result['receipt'];
    }

    /** The first faction payment can precede the first market visit. Run inside the signal transaction.
     * @return array<string,mixed>
     */
    public function settleSignal(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): array
    {
        if (!$this->captains->connection()->isTransactionActive()) {
            throw new \LogicException('A signal requires a locked captain transaction.');
        }

        return $this->apply($this->commission($state, $now), $effects, $key, 'signal', $now)['receipt'];
    }

    /** @param array<string,scalar|null> $details
     * @return array<string,mixed>
     */
    public function settleNote(CaptainState $state, CommandKey $key, int $delta, int $other, array $details, \DateTimeImmutable $now): array
    {
        $effects = new Effects(purseDeltaMinor: $delta, receipt: $details, ledger: $delta ? [LedgerLine::silver($delta, 'note:'.$other)] : []);

        return $this->apply($state, $effects, $key, 'market_note', $now)['receipt'];
    }

    /** @return array{state:CaptainState,receipt:array<string,mixed>,receiptId:int} */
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

        return ['state' => $next, 'receipt' => $receipt, 'receiptId' => $receiptId];
    }
}
