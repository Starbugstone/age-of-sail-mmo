<?php

declare(strict_types=1);

namespace App\Market;

use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Company\CompanyNews;
use App\Company\Officers;
use App\Crisis\Crises;
use App\Duel\AtSea;
use App\Economy\CommandInput;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\FleetBank;
use App\Economy\ItemGrant;
use App\Economy\Ledger;
use App\Economy\LedgerLine;
use App\Log\Logbook;
use App\Movement\MovementData;
use App\Movement\MovementException;
use App\Movement\MovementService;
use App\Movement\MovementStore;
use App\Movement\Pose;
use App\Movement\VoyageStore;
use App\Shipyard\Refits;
use App\Shipyard\Repairs;
use App\World\WorldMap;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-import-type CaptainRow from CaptainStore
 * @phpstan-import-type Costs from CaptainStore
 * @phpstan-import-type Line from MarketRules
 * @phpstan-import-type MovementRow from MovementStore
 * @phpstan-import-type Settlement from WorldMap
 * @phpstan-import-type Order from OrderRequest
 * @phpstan-import-type Candidate from MarketLeads
 *
 * @phpstan-type Destination array{0:string,1:int,2:float,3:float,4:int,5:int,6:int,7:int,8:int,9:?int}
 * @phpstan-type Destinations array{tick:int,goods:array<string,list<Destination>>}
 */
final class MarketService
{
    public const HULL = 'hero-merchant';
    public const LOOK = ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Admiralty', 'sash' => 'Scarlet', 'hat' => true, 'beard' => false, 'queue' => true];

    public function __construct(private readonly CaptainStore $captains, private readonly MovementStore $movement, private readonly MovementService $pilot, private readonly MovementData $data, private readonly WorldMap $world, private readonly MarketRules $rules, private readonly ClockInterface $clock, private readonly Ledger $ledger, private readonly PortMarket $market, private readonly Refits $refits, private readonly MarketMoves $moves, private readonly MarketLeads $leads, private readonly FleetBank $bank, private readonly VoyageStore $voyages, private readonly MarketBook $book, private readonly MarketActivity $activity, private readonly AtSea $duels, private readonly Repairs $repairs, private readonly Logbook $log, private readonly Officers $officers, private readonly CompanyNews $news, private readonly Crises $crises)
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
        $this->requireCommodity($good);
        $entries = $this->book->entries($user);
        $captain ??= $this->captains->activeId($user);
        $live = $this->liveShip($captain);
        $catalogue = $this->world->settlements();
        $scan = $ports ?? array_keys($entries);
        if (null === $ports && null !== $live) {
            // Search static quay positions only. Unknown remote ports never trigger a stock read.
            foreach ($catalogue as $id => $port) {
                if (!isset($entries[$id]) && $this->atQuay($live[0], $live[1], $port)) {
                    $scan[] = $id;
                }
            }
        }
        $now = (int) $this->clock->now()->format('Uv');
        $offers = [];
        foreach ($scan as $id) {
            $port = $catalogue[$id] ?? throw new MarketRefusal('port_unknown', 'Unknown port.', 404);
            $entry = $entries[$id] ?? null;
            $quote = $entry['snapshot'][$good]['quote'] ?? null;
            if (null !== $live && $this->atQuay($live[0], $live[1], $port)) {
                $listing = $this->market->listings($id, $port['rank'])[$good] ?? null;
                if (null !== $listing) {
                    $offers[] = ['port' => $id, ...$this->rules->publicQuote($listing['line'], $listing['stock']), ...$this->stamp(null, $now)];
                }
            } elseif (null !== $quote && null !== $entry) {
                $offers[] = ['port' => $id, ...$quote, ...$this->stamp($entry, $now)];
            }
        }

        return $offers;
    }

    /**
     * @param array{observedAt:int,source:string,sourceRef?:?string}|null $entry
     *
     * @return array{observedAt:int,source:string,sourceRef?:string,serverTimeMs:int}
     */
    private function stamp(?array $entry, int $now): array
    {
        $stamp = ['observedAt' => $entry['observedAt'] ?? $now, 'source' => $entry['source'] ?? 'docked'];
        if (isset($entry['sourceRef'])) {
            $stamp['sourceRef'] = $entry['sourceRef'];
        }
        $stamp['serverTimeMs'] = $now;

        return $stamp;
    }

    /**
     * @return array{MovementRow, Pose}|null
     */
    private function liveShip(?int $captainId): ?array
    {
        if (null === $captainId) {
            return null;
        }
        // A read must never take the helm or advance an offline voyage.
        $ship = $this->movement->findCaptains([$captainId])[$captainId] ?? null;
        $ms = (int) $this->clock->now()->format('Uv');
        if (null === $ship || $ship['scene_id'] !== $this->data->seaSceneId() || $ship['lease_until_ms'] <= $ms) {
            return null;
        }

        return [$ship, $ship['plan']->evaluate(min($ms, $ship['plan_end_ms']))];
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
        $live = $this->liveShip($captainId);

        return null !== $live && $this->atQuay($live[0], $live[1], $port);
    }

    /** @return array<string,mixed> */
    public function board(int $userId, ?int $captainId, string $id): array
    {
        $port = $this->port($id);

        $board = $this->captains->connection()->transactional(function () use ($id, $userId, $captainId, $port) {
            $captainId ??= $this->captains->activeId($userId);
            [$captain, $cost] = $this->captains->snapshotWithCosts($captainId);
            $local = $this->canInspect($captainId, $port);
            $stock = $lines = $quotes = [];
            $entry = !$local ? ($this->book->entries($userId, $id)[$id] ?? null) : null;
            $stamp = ($local || null !== $entry) ? $this->stamp($entry, (int) $this->clock->now()->format('Uv')) : [];
            if (!$local) {
                foreach ($entry['snapshot'] ?? [] as $key => $item) {
                    $quotes[$key] = [...$item['quote'], ...$stamp];
                }
            } else {
                foreach ($this->market->listings($id, $port['rank']) as $key => $listing) {
                    $stock[$key] = $listing['stock'];
                    $lines[$key] = [...$listing['line'], ...$stamp];
                }
            }

            return [
                ...$stamp,
                'refits' => Refits::names(Refits::of($captain)),
                ...(null === $captain ? [] : array_filter(['berthKg' => $this->officers->spaceKg($captain->company), 'haggle' => $this->officers->haggleAt($captain->company, Refits::gunPairs(Refits::of($captain)), $port['rank'])])),
                'condition' => $this->repairs->condition($captainId, $captain->activeHull ?? self::HULL),
                'entrepot' => (object) ($captain->entrepot ?? []), 'hold' => (object) ($captain->hold ?? []), 'purse' => $captain->purseMinor ?? $this->rules->grant(), 'stock' => (object) $stock,
                ...($local ? ['lines' => $lines] : ['quotes' => $quotes]),
                'cost' => ['hold' => (object) $cost['hold'], 'entrepot' => (object) $cost['entrepot']],
            ];
        });

        return [...$board, 'news' => [], 'events' => []];
    }

    /**
     * Trade leads at this port for the tab's captain (docs/api.md#trade-leads): for each good listed
     * here, the best buyers for what the captain could buy now (Max buy: purse, free hold, live
     * stock), and for each good in the hold, the best buyers for that stack at its recorded cost.
     * Read-only: the local side is live, destinations come from the account book.
     *
     * @return array{port:string,tick:int,surveyedAtMs:int,serverTimeMs:int,limits:array<string,int>,buy:object,held:object}
     */
    public function leads(int $userId, ?int $captainId, string $id): array
    {
        $port = $this->port($id);
        $entries = $this->book->entries($userId);
        $now = (int) $this->clock->now()->format('Uv');
        $survey = ['tick' => $this->rules->tick(intdiv($now, 1000)), 'goods' => []];
        $towns = array_column($this->world->region()['settlements'], null, 'id');
        foreach ($entries as $dest => $entry) {
            $town = $towns[$dest];
            foreach ($entry['snapshot'] as $good => ['listing' => $item]) {
                $line = $item['line'];
                $survey['goods'][$good][] = [$dest, $town['rank'], $town['pos']['x'], $town['pos']['z'], $line['target'], $line['value'], $line['flow'], $line['swing'], $item['stock'], $line['substituteBp'] ?? null];
            }
        }
        [$listings, $captain, $costs] = $this->captains->connection()->transactional(function () use ($id, $userId, $captainId, $port, $entries): array {
            $captainId ??= $this->captains->activeId($userId);
            [$captain, $cost] = $this->captains->snapshotWithCosts($captainId);

            $listings = $this->canInspect($captainId, $port)
                ? $this->market->listings($id, $port['rank'])
                : array_map(static fn (array $item) => $item['listing'], $entries[$id]['snapshot'] ?? []);

            return [$listings, $captain, $cost];
        });
        $hold = $captain->hold ?? [];
        $purse = $captain->purseMinor ?? $this->rules->grant();
        // The hold check of an order (execute()): the active hull's capacity, before the first order the starter hull's.
        $hull = $this->data->hull($captain->activeHull ?? self::HULL) ?? throw new \LogicException('Unknown hull.');
        $freeKg = $hull->cargoCapacityKg - $this->rules->mass($hold) - $this->refits->mass($captain);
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

        $stamp = fn (array $buyer): array => [...$buyer, ...$this->stamp($entries[$buyer['port']], $now)];
        foreach ($buy as $good => $buyers) {
            $buy[$good] = array_map($stamp, $buyers);
        }
        foreach ($held as $good => $buyers) {
            $held[$good] = array_map($stamp, $buyers);
        }

        return [
            'port' => $id, 'tick' => $survey['tick'], 'surveyedAtMs' => $this->rules->tickStartMs($survey['tick']),
            'serverTimeMs' => $now, 'limits' => $this->leads->limits(),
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
        foreach ($survey['goods'][$this->rules->stockId($good)] ?? [] as [$port, , $x, $z, $target, $value, $flow, $swing, $basis, $substituteBp]) {
            if ($port === $here['id']) {
                continue;
            }
            $km = MarketLeads::km($here['pos']['x'], $here['pos']['z'], $x, $z);
            if ($km <= $range) {
                $line = compact('target', 'value', 'flow', 'swing');
                if (null !== $substituteBp) {
                    $line['substituteBp'] = $substituteBp;
                }
                $out[] = ['port' => $port, 'km' => $km, 'listing' => ['line' => $this->rules->cargoLine($line, $good), 'stock' => $basis]];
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
        } elseif ('repair' !== $order['side'] && !$this->rules->known($order['commodity'])) {
            throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
        }
        $kind = match ($order['side']) {
            'refit', 'repair' => $order['side'],
            'store','withdraw' => 'transfer','cast','haul' => 'fishing',default => 'market',
        };
        // Cargo moves to and from the entrepôt anywhere; only goods the town trades can be bought or sold.
        $listed = false;
        if ('market' === $kind) {
            $stockId = $this->rules->stockId($order['commodity']);
            $listed = ('buy' !== $order['side'] || $stockId === $order['commodity']) && isset($this->rules->lines($id, $port['rank'], $this->rules->tick($this->clock->now()->getTimestamp()))[$stockId]);
            if (!$listed) {
                throw new MarketRefusal('not_traded', $port['name'].' does not trade '.$this->rules->name($order['commodity']).'.', 409);
            }
        }
        $key = CommandKey::of($commandId, $kind, ['port' => $id, ...$order]);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        for ($attempt = 1;; ++$attempt) {
            try {
                return $db->transactional(fn (): array => $this->execute($userId, $captainId, $port, $listed, $key, $order));
            } catch (RetryableException) {
                $this->crises->reset();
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
        $voyage = null === $ship ? null : $this->voyages->lock($ship['id']);
        [$state, $costs] = $this->captains->loadLockedWithCosts($captain, $account['name']);
        $id = $port['id'];
        $commodity = $order['commodity'];
        $now = $this->clock->now()->setTimezone($utc);
        $ms = (int) $now->format('Uv');
        if (null === $ship || $ship['scene_id'] !== $this->data->seaSceneId() || $ship['lease_until_ms'] <= $ms || $ship['epoch'] !== $order['epoch'] || $ship['hull_id'] !== $state->activeHull) {
            throw new MarketRefusal('helm_required', 'Rejoin the ship at this harbour.');
        }
        $fishing = in_array($order['side'], ['cast', 'haul'], true);
        if ($fishing) {
            try {
                $this->duels->disengage($ship, $ms);
            } catch (MovementException $e) {
                throw new MarketRefusal($e->errorCode, $e->getMessage(), $e->status);
            }
            if ($ship['lease_until_ms'] <= $ms) {
                throw new MarketRefusal('helm_required', 'Rejoin the ship at this harbour.');
            }
            $now = AtSea::eventTime($now, $ms);
        }
        $pose = $this->pilot->tradingPose($ship, $voyage, $ms);
        if (!$fishing && !$this->atQuay($ship, $pose, $port)) {
            throw new MarketRefusal('not_at_quay', 'Stop at this harbour with sails furled and oars stowed.');
        }
        if (in_array($order['side'], ['refit', 'repair'], true) && ($ship['town_walk']['port'] ?? null) !== $id) {
            throw new MarketRefusal('dock_required', 'Dock here before visiting the shipyard.');
        }
        $state = $this->commission($state, $now);
        if ('repair' === $order['side']) {
            $effects = $this->repairs->purchase($state, $id, $order);

            return $this->apply($state, $effects, $key, 'repair', $now)['receipt'];
        }
        if ('refit' === $order['side']) {
            $effects = $this->refits->purchase($state, $id, $commodity, $order['total'] ?? 0);
            $result = $this->apply($state, $effects, $key, 'refit', $now);
            $this->updateLoad($result['state'], $now);

            return $result['receipt'];
        }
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
            $units = $setting ? 0 : $this->officers->haul($state->company, $this->data->catchUnits($ground, $ms - $cast, $bout));
            $ready = $setting ? null : $ms + 1000 * $rules['cooldownSec'];
            $db->update('movement_actor', ['cast_ms' => $setting ? $ms : null, 'cast_ground' => $setting ? $ground['id'] : null, 'fish_ready_ms' => $ready], ['id' => $ship['id']]);
            $commodity = $this->rules->catchId($ground['kind']);
            $receipt = [
                'commodity' => $commodity,
                'side' => $order['side'],
                'settlementId' => $id,
                'groundId' => $ground['id'],
                'groundName' => $ground['name'],
                'groundKind' => $ground['kind'],
                'bout' => $bout,
                'units' => $units,
                'readyMs' => $ready,
            ];
            $effects = new Effects(cargoDeltas: $setting ? [] : ['hold' => [$commodity => $units]], receipt: $receipt, ledger: $setting ? [] : [new LedgerLine('hold', $commodity, $units, 'fishing')]);
            $result = $this->apply($state, $effects, $key, 'fishing', $now);
            $held = $state->hold[$commodity] ?? 0;
            $basis = [['hold', $commodity, CostBasis::after($costs['hold'][$commodity] ?? null, $held, $units, 0)]];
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
            $stockId = $this->rules->stockId($commodity);
            $listing = $this->market->lock($id, $port['rank'], $stockId);
            $stock = $listing['stock'];
            $line = $listing['line'];
            $buy = 'buy' === $order['side'];
            $total = $this->rules->quote($this->rules->cargoLine($line, $commodity), $stock, $buy, $order['units']);
            if (null === $total) {
                // Never fill fewer units than asked: say how many the quay can take now.
                $available = max(0, $buy ? MarketRules::available($line, $stock) : 2 * $line['target'] - $stock);
                if ($buy && isset($line['residentReserve'])) {
                    throw new MarketRefusal('price_changed', 'The town keeps this for its own people. '.($available ? 'Only '.$available : 'None').' is for sale.', extra: ['available' => $available]);
                }
                throw new MarketRefusal('price_changed', ($buy ? 'Only '.$available.' left to buy.' : 'The market can take only '.$available.' more.').' Check the new quote.', extra: ['available' => $available]);
            }
            $total = Officers::haggled($total, $buy, $this->officers->haggleAt($state->company, Refits::gunPairs(Refits::of($state)), $port['rank']));
            // A limit order: any better total fills, a worse one only up to the limit the captain sent.
            $limit = $buy ? $order['maxTotal'] ?? 0 : $order['minTotal'] ?? \PHP_INT_MAX;
            if ($buy ? $total > $limit : $total < $limit) {
                throw new MarketRefusal('price_changed', 'The price moved beyond your limit. Check the new quote.', extra: ['units' => $order['units'], 'total' => $total, ($buy ? 'maxTotal' : 'minTotal') => $this->rules->limit($total, $buy)]);
            }
            $delta = $buy ? $order['units'] : -$order['units'];
            $silver = $buy ? -$total : $total;
            $counterparty = 'market:'.$id;
            $crisis = $buy ? null : $this->crises->helps($id, $stockId, $listing['tick']);
            $cost = $buy ? null : CostBasis::share($costs['hold'][$commodity] ?? null, $state->hold[$commodity] ?? 0, $order['units']);
            $profit = null === $cost ? null : $total - $cost;
            $effects = new Effects(purseDeltaMinor: $silver, cargoDeltas: ['hold' => [$commodity => $delta]], receipt: ['settlementId' => $id, ...$order, 'total' => $total, 'stockAfter' => $stock - $delta, ...($buy ? [] : ['profit' => $profit]), ...(null === $crisis ? [] : ['crisis' => $crisis['cycle']])], ledger: [LedgerLine::silver($silver, $counterparty), new LedgerLine('hold', $commodity, $delta, $counterparty)]);
            $result = $this->apply($state, $effects, $key, 'market', $now);
            $entry = $this->book->entries($userId, $id)[$id] ?? null;
            $age = isset($entry['snapshot'][$stockId]) ? max(0, (int) $now->format('Uv') - $entry['observedAt']) : null;
            $this->activity->record($userId, $order['side'], $age, $profit);
            $this->moves->recordOrder($state->id, $result['receiptId'], $id, $stockId, $order['side'], $order['units'], $total, $line, $stock, $stock - $delta, $now);
            $basis = [['hold', $commodity, CostBasis::after($costs['hold'][$commodity] ?? null, $state->hold[$commodity] ?? 0, $delta, $buy ? $total : 0)]];
            // merchant_flow holds the merchant units inside this stock, so a later read recovers only
            // the balance and adds the merchant units of its own moment (PortMarket::project).
            // price_stock is no longer read; it keeps the live stock so a rolled-back release resumes from it.
            $changes = ['units' => $stock - $delta, 'price_stock' => $stock - $delta, 'tick' => $listing['tick'], 'merchant_flow' => $listing['merchant'], 'revision' => $listing['revision'] + 1];
            if (!$buy && $this->rules->endsFamine($line, $stock - $delta)) {
                $changes['relief_at_ms'] = (int) $this->clock->now()->format('Uv');
            }
            $db->update('port_stock', $changes, ['settlement_id' => $id, 'commodity_id' => $stockId]);
            if (null !== $crisis) {
                $this->crises->help($crisis, $userId, $state->id, $order['units'], $listing['tick'], (int) $now->format('Uv'));
            }
        }
        foreach ($basis as [$store, $good, $cost]) {
            if (($result['state']->cargo($store)[$good] ?? 0) > 0) {
                $this->captains->setCost($state->id, $store, $good, $cost);
            }
        }
        $this->updateLoad($result['state'], $now);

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
                $visit = $this->ashore($user, $captainId, $key, $epoch);
                if (isset($visit['receipt'])) {
                    return $visit['receipt'];
                }
                [$state, $port, $now] = [$visit['state'], $visit['port'], $visit['now']];
                if ($this->port($port)['rank'] !== $this->bank->portRank) {
                    throw new MarketRefusal('no_bank', 'This town has no bank.');
                }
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

    /**
     * Opens a command given in a town, inside the caller's transaction: locks the captain, the ship
     * and the inventory, and answers the earlier receipt of a repeated command instead.
     *
     * @return array{receipt:array<string,mixed>}|array{state:CaptainState,port:string,now:\DateTimeImmutable}
     */
    public function ashore(int $user, ?int $captainId, CommandKey $key, int $epoch): array
    {
        $known = $this->recognise($user, $captainId, $key);
        if (isset($known['receipt'])) {
            return $known;
        }
        [$captain, $name] = [$known['captain'], $known['name']];
        $ship = $this->helm($captain['id'], $epoch);
        $voyage = $this->voyages->lock($ship['id']);
        $now = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $ms = (int) $now->format('Uv');
        if (VoyageStore::SAILING === ($voyage['status'] ?? null)) {
            throw new MarketRefusal('helm_required', 'Rejoin the ship and end any voyage.');
        }
        $port = $ship['town_walk']['port'] ?? null;
        if (!\is_string($port) || isset($ship['town_walk']['outpost']) || !$this->atQuay($ship, $ship['plan']->evaluate(min($ms, $ship['plan_end_ms'])), $this->port($port))) {
            throw new MarketRefusal('dock_required', 'Dock at a town first.');
        }

        return ['state' => $this->commission($this->captains->loadLocked($captain, $name), $now), 'port' => $port, 'now' => $now];
    }

    /**
     * Opens a command that can be given at sea, inside the caller's transaction: locks the captain, the
     * ship and the inventory, and answers the earlier receipt of a repeated command instead.
     *
     * @return array{receipt:array<string,mixed>}|array{state:CaptainState,now:\DateTimeImmutable}
     */
    public function aboard(int $user, ?int $captainId, CommandKey $key, int $epoch): array
    {
        $known = $this->recognise($user, $captainId, $key);

        if (isset($known['receipt'])) {
            return $known;
        }
        $this->helm($known['captain']['id'], $epoch);

        return ['state' => $this->captains->loadLocked($known['captain'], $known['name']), 'now' => $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))];
    }

    /**
     * Locks the ship for the tab that has her helm. Another tab that joined since has a newer epoch.
     *
     * @return MovementRow
     */
    private function helm(int $captainId, int $epoch): array
    {
        $ship = $this->movement->lock($captainId);
        if (null === $ship || $ship['epoch'] !== $epoch || $ship['lease_until_ms'] <= (int) $this->clock->now()->format('Uv') || $ship['scene_id'] !== $this->data->seaSceneId() || null !== $ship['removed_at_ms']) {
            throw new MarketRefusal('helm_required', 'Rejoin the ship first.');
        }

        return $ship;
    }

    /** @return array{receipt:array<string,mixed>}|array{captain:CaptainRow,name:string} */
    private function recognise(int $user, ?int $captainId, CommandKey $key): array
    {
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

            return ['receipt' => $previous['response']];
        }

        return ['captain' => $captain, 'name' => $account['name']];
    }

    /**
     * Signing on, paying or choosing for an officer, and wages at docking. The caller holds the
     * captain, ship and inventory locks.
     *
     * @return array<string,mixed>
     */
    public function settleCompany(CaptainState $state, Effects $effects, CommandKey $key, string $kind, \DateTimeImmutable $now): array
    {
        $result = $this->apply($state, $effects, $key, $kind, $now);
        $this->updateLoad($result['state'], $now);

        return $result['receipt'];
    }

    /**
     * A commission taken, decided or paid, or the traits a captain carries. The caller holds the
     * captain and inventory locks, and the ship's when traits change.
     *
     * @return array<string,mixed>
     */
    public function settleCalling(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): array
    {
        $result = $this->apply($state, $effects, $key, 'calling', $now);
        if ($result['state']->calling->traits !== $state->calling->traits) {
            $this->updateLoad($result['state'], $now);
        }

        return $result['receipt'];
    }

    public function commission(CaptainState $state, \DateTimeImmutable $now): CaptainState
    {
        if (0 !== $state->revision) {
            return $state;
        }
        $grant = $this->rules->grant();
        $initial = new Effects(purseDeltaMinor: $grant, itemsAdded: [new ItemGrant(self::HULL, 0)], receipt: ['startingPurseMinor' => $grant, 'activeHull' => self::HULL], ledger: [LedgerLine::silver($grant, 'grant:start')]);

        return $this->apply($state, $initial, CommandKey::of('server:create', 'create', []), 'create', $now)['state'];
    }

    private function updateLoad(CaptainState $state, \DateTimeImmutable $now): void
    {
        $cargoKg = $this->rules->mass($state->hold);
        $hull = $this->data->hull($state->activeHull);
        if (null === $hull || $cargoKg + $this->refits->mass($state) > $hull->cargoCapacityKg) {
            throw new MarketRefusal('hold_full', 'Insufficient cargo space.');
        }
        [$load, $flags] = $this->refits->loadout($state, $cargoKg, $hull->cargoCapacityKg);
        $this->pilot->changeLoad($state->id, $load, $flags, (int) $now->format('Uv'));
    }

    /** Caller holds the captain and inventory locks.
     * @param array<string,mixed>|null $duel
     *
     * @return array<string,mixed>
     */
    public function settleToll(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now, ?array $duel = null): array
    {
        return $this->spendAtSea($state, $effects, $key, 'toll', $now, $duel);
    }

    /** A sale to an outpost. The caller holds the captain, ship and inventory locks and read the costs under them.
     * @param Costs $costs
     *
     * @return array<string,mixed>
     */
    public function settleProvisions(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now, array $costs): array
    {
        return $this->spendAtSea($state, $effects, $key, 'outpost', $now, costs: $costs);
    }

    /** What a story's choice cost and gave. The caller holds the captain, ship and inventory locks.
     * @param array<string,int> $most units each good could have brought: room is asked for whatever the end was
     *
     * @return array<string,mixed>
     */
    public function settleStory(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now, array $most): array
    {
        $hull = $this->data->hull($state->activeHull);
        if ($most && (null === $hull || $this->rules->mass($state->hold) + $this->rules->mass($most) + $this->refits->mass($state) > $hull->cargoCapacityKg)) {
            throw new MarketRefusal('hold_full', 'Make room in the hold first.');
        }

        return $this->spendAtSea($state, $effects, $key, 'story', $now);
    }

    public function settleAmmunition(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): void
    {
        $this->spendAtSea($state, $effects, $key, 'kraken_ammo', $now);
    }

    public function settleDuelAmmunition(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): void
    {
        $this->spendAtSea($state, $effects, $key, 'duel_ammo', $now);
    }

    /** An administrator's correction (App\Admin\CaptainStores). The caller holds the captain, ship and inventory locks. */
    public function settleStores(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): void
    {
        $this->spendAtSea($state, $effects, $key, 'admin_stores', $now);
    }

    public function settlePrize(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now): void
    {
        $this->apply($this->commission($state, $now), $effects, $key, 'kraken_prize', $now);
    }

    /** @param array<string,mixed>|null $duel
     * @param Costs|null $costs
     *
     * @return array<string,mixed>
     */
    private function spendAtSea(CaptainState $state, Effects $effects, CommandKey $key, string $kind, \DateTimeImmutable $now, ?array $duel = null, ?array $costs = null): array
    {
        $costs ??= $this->captains->costs($state->id, lock: true);
        $result = $this->apply($state, $effects, $key, $kind, $now, $duel);
        if ($effects->cargoDeltas) {
            $this->updateLoad($result['state'], $now);
        }
        foreach ($effects->cargoDeltas['hold'] ?? [] as $id => $delta) {
            $this->captains->setCost($state->id, 'hold', $id, CostBasis::after($costs['hold'][$id] ?? null, $state->hold[$id] ?? 0, $delta));
        }

        return $result['receipt'];
    }

    /** The first faction payment can precede the first market visit. Run inside the signal transaction.
     * @param array<string,mixed>|null $duel
     *
     * @return array<string,mixed>
     */
    public function settleSignal(CaptainState $state, Effects $effects, CommandKey $key, \DateTimeImmutable $now, ?array $duel = null): array
    {
        if (!$this->captains->connection()->isTransactionActive()) {
            throw new \LogicException('A signal requires a locked captain transaction.');
        }

        return $this->apply($this->commission($state, $now), $effects, $key, 'signal', $now, $duel)['receipt'];
    }

    /** @param array<string,scalar|null> $details
     * @return array<string,mixed>
     */
    public function settleNote(CaptainState $state, CommandKey $key, int $delta, int $other, array $details, \DateTimeImmutable $now): array
    {
        $effects = new Effects(purseDeltaMinor: $delta, receipt: $details, ledger: $delta ? [LedgerLine::silver($delta, 'note:'.$other)] : []);

        return $this->apply($state, $effects, $key, 'market_note', $now)['receipt'];
    }

    /** @param array<string,mixed>|null $duel
     * @return array{state:CaptainState,receipt:array<string,mixed>,receiptId:int}
     */
    private function apply(CaptainState $state, Effects $effects, CommandKey $key, string $kind, \DateTimeImmutable $now, ?array $duel = null): array
    {
        try {
            $next = $effects->applyTo($state);
        } catch (\DomainException) {
            throw new MarketRefusal('insufficient_balance', 'Check your silver and cargo.');
        }
        $port = $effects->receipt['settlementId'] ?? null;
        $company = $this->officers->worked($next->company, $kind, $effects->receipt ?? [], \is_string($port) ? $this->port($port)['rank'] : 0);
        $next = $next->withCompany($company);
        $receipt = [...($effects->receipt ?? []), 'commandId' => $key->commandId, 'kind' => $kind, 'appliedAtMs' => (int) $now->format('Uv'), 'revisionAfter' => $next->revision];
        if ($duel) {
            $receipt['duel'] = $duel;
        }
        $this->captains->write($state, $next, $effects, $now);
        $receiptId = $this->captains->insertReceipt($state->id, $key, $kind, $receipt, $next->revision, $now);
        $this->ledger->append($state, $receiptId, $effects->ledger, $now);
        $this->log->acted($state->id, $kind, $receipt);
        // A prize is paid by whichever ship polls first, so that answer may be another captain's.
        if ($company->rev !== $state->company->rev && 'kraken_prize' !== $kind) {
            $this->news->tell($company);
        }

        return ['state' => $next, 'receipt' => $receipt, 'receiptId' => $receiptId];
    }
}
