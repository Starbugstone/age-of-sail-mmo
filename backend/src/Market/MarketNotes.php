<?php

declare(strict_types=1);

namespace App\Market;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Faction\SignalRules;
use App\Faction\SignalService;
use App\Movement\MovementService;
use App\World\SharedData;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-type Offer array{offerId:string,seller:int,name:string,priceMinor:int,expires:int,ports:array<string,int>}
 * @phpstan-type Order array{commandId:string,epoch:int,recipient:string,priceMinor:int,port:string}|array{commandId:string,epoch:int,seller:int,offerId:string}
 */
final class MarketNotes
{
    private const LIFETIME_MS = 300000;

    /** @var array{noteMaxPriceMinor:int,notesSoldPerDay:int,notesBoughtPerDay:int,noteBuyerSalePorts:int} */
    private array $rules;

    public function __construct(string $sharedDataDir, private readonly Connection $db, private readonly SignalService $signals, private readonly SignalRules $factions, private readonly CaptainStore $captains, private readonly MovementService $movement, private readonly MarketService $market, private readonly MarketBook $book, private readonly AuditLog $audit, private readonly MarketActivity $activity, private readonly ClockInterface $clock)
    {
        /** @var array{noteMaxPriceMinor:int,notesSoldPerDay:int,notesBoughtPerDay:int,noteBuyerSalePorts:int} $rules */
        $rules = SharedData::json($sharedDataDir.'/economy/market-book.json');
        $this->rules = $rules;
    }

    /** @return list<Offer> */
    public function inbox(int $captain): array
    {
        $now = (int) $this->clock->now()->format('Uv');
        $rows = $this->db->fetchFirstColumn('SELECT note_offer FROM fleet_standing WHERE note_recipient = ? AND JSON_VALUE(note_offer, "$.expires") > ? ORDER BY user_id LIMIT 20', [$captain, $now]);

        return array_map(static fn (string $json): array => self::decode($json), $rows);
    }

    /** @return Offer */
    private static function decode(string $json): array
    {
        return json_decode($json, true, 8, JSON_THROW_ON_ERROR);
    }

    /** @param Order $order
     * @return array<string,mixed>
     */
    public function send(int $user, int $id, array $order): array
    {
        $key = CommandKey::of($order['commandId'], 'market_note', $order);
        if (isset($order['recipient'])) {
            if ($order['priceMinor'] < 0 || $order['priceMinor'] > $this->rules['noteMaxPriceMinor']) {
                throw new MarketRefusal('note_price', 'Check the note price.');
            }
            $other = (int) $this->db->fetchOne('SELECT id FROM captain WHERE name = ?', [$order['recipient']]);
            if (!$other) {
                $other = (int) $this->db->fetchOne('SELECT c.id FROM user_account u JOIN captain c ON c.user_id=u.id WHERE u.display_name=? AND c.name IS NULL', [$order['recipient']]);
            }
        } else {
            $other = $order['seller'];
        }
        $peer = (int) $this->db->fetchOne('SELECT user_id FROM captain WHERE id=?', [$other]);
        if (!$peer || $peer === $user || $id === $other) {
            throw new MarketRefusal('note_target', 'Choose a captain of another fleet.');
        }
        $this->db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            return $this->db->transactional(function () use ($user, $id, $other, $peer, $order, $key): array {
                $owners = [$user, $peer];
                sort($owners);
                foreach ($owners as $owner) {
                    $reputation[$owner] = $this->signals->standing($owner, true)['reputation'];
                }
                $ids = [$id => $user, $other => $peer];
                ksort($ids);
                foreach ($ids as $captain => $owner) {
                    $rows[$captain] = $this->captains->lock($captain, $owner) ?? throw new MarketRefusal('captain_unknown', 'Captain unavailable.');
                }
                $stored = $this->captains->findReceipt($id, $key->commandId);
                if (null !== $stored) {
                    if (!hash_equals($stored['request_hash'], $key->requestHash)) {
                        throw new MarketRefusal('idempotency_conflict', 'Order number already used.');
                    }

                    return $stored['response'];
                }
                if ($this->factions->opposed($reputation[$user], $reputation[$peer])) {
                    throw new MarketRefusal('note_faction', 'A Merchant fleet and a Pirate fleet cannot exchange notes.');
                }
                $now = $this->movement->meeting($id, $order['epoch'], $other);
                $ms = (int) $now->format('Uv');
                foreach ($owners as $owner) {
                    $account = $this->captains->account($owner);
                    if (null === $account || $account['suspended']) {
                        throw new MarketRefusal('account_suspended', 'Account unavailable.');
                    }
                    $names[$owner] = $account['name'];
                }
                $state = $this->market->commission($this->captains->loadLocked($rows[$id], $names[$user]), $now);
                if (isset($order['recipient'])) {
                    $offerId = $this->offer($user, $id, $peer, $other, $state->name, $order['port'], $order['priceMinor'], $ms);

                    return $this->market->settleNote($state, $key, 0, $other, compact('offerId'), $now);
                }
                $raw = $this->db->fetchOne('SELECT note_offer FROM fleet_standing WHERE user_id=? AND note_recipient=? FOR UPDATE', [$peer, $id]);
                $offer = $raw ? self::decode((string) $raw) : null;
                if (!$offer || $offer['seller'] !== $other || $offer['offerId'] !== $order['offerId'] || $offer['expires'] <= $ms) {
                    throw new MarketRefusal('note_expired', 'Refresh your offers.');
                }
                $price = $offer['priceMinor'];
                if ($price > $this->rules['noteMaxPriceMinor']) {
                    throw new MarketRefusal('note_price', 'This offer exceeds the current price cap.');
                }
                if ($price) {
                    $this->requireTrader($user);
                    $this->countSale($peer, 'sold', $this->rules['notesSoldPerDay'], $ms);
                    $this->countSale($user, 'bought', $this->rules['notesBoughtPerDay'], $ms);
                }
                $this->activity->record($user, 'note');
                $changed = $this->copy($peer, $user, $offer);
                $this->db->update('fleet_standing', ['note_recipient' => null, 'note_offer' => null], ['user_id' => $peer]);
                $details = ['offerId' => $offer['offerId'], 'seller' => $peer, 'buyer' => $user, 'priceMinor' => $price, 'entries' => $changed];
                $receipt = $this->market->settleNote($state, $key, -$price, $other, $details, $now);
                if ($price) {
                    $seller = $this->market->commission($this->captains->loadLocked($rows[$other], $names[$peer]), $now);
                    $credit = CommandKey::of('server:note:'.$offer['offerId'], 'market_note', $details);
                    $this->market->settleNote($seller, $credit, $price, $id, $details, $now);
                    $this->audit->recordNow(AuditType::NOTE_SALE, context: $details + ['sellerCaptain' => $other, 'buyerCaptain' => $id]);
                }

                return $receipt;
            });
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'Market busy. Retry this command.', 503);
        }
    }

    private function offer(int $user, int $id, int $peer, int $other, string $name, string $selection, int $price, int $ms): string
    {
        $port = '*' === $selection ? null : $selection;
        $ports = $this->db->fetchAllKeyValue('SELECT port_id, observed_at FROM market_book_entry WHERE account_id=?'.(null === $port ? '' : ' AND port_id=?'), null === $port ? [$user] : [$user, $port]);
        if (!$ports) {
            throw new MarketRefusal('note_empty', 'Choose an entry in your market book.');
        }
        if ($price && null === $port) {
            $known = $this->db->fetchAllKeyValue('SELECT port_id, observed_at FROM market_book_entry WHERE account_id=?', [$peer]);
            foreach ($ports as $place => $at) {
                if (($known[$place] ?? -1) >= $at) {
                    unset($ports[$place]);
                }
            }
            if (!$ports) {
                throw new MarketRefusal('note_stale', 'No newer entries.');
            }
        }
        $offerId = bin2hex(random_bytes(16));
        $offer = ['offerId' => $offerId, 'seller' => $id, 'name' => $name, 'priceMinor' => $price, 'expires' => $ms + self::LIFETIME_MS, 'ports' => array_map('intval', $ports)];
        $this->db->update('fleet_standing', ['note_recipient' => $other, 'note_offer' => json_encode($offer, JSON_THROW_ON_ERROR)], ['user_id' => $user]);

        return $offerId;
    }

    /** @param Offer $offer */
    private function copy(int $seller, int $buyer, array $offer): int
    {
        $ports = $offer['ports'];
        ksort($ports);
        $entries = $this->book->entries($seller, 1 === count($ports) ? array_key_first($ports) : null);
        $changed = 0;
        foreach ($ports as $port => $time) {
            $entry = $entries[$port] ?? null;
            if ($entry && $entry['observedAt'] === $time && $this->book->write($buyer, $port, $time, 'shared', $offer['name'], $entry['snapshot'])) {
                ++$changed;
            } elseif ($offer['priceMinor']) {
                throw new MarketRefusal('note_stale', 'Some entries changed or are already known. No silver moved.');
            }
        }
        if (!$changed) {
            throw new MarketRefusal('note_stale', 'No newer entries.');
        }

        return $changed;
    }

    /**
     * Paying for a note takes profitable sales in several ports, by any captain of the fleet, so a
     * throwaway account cannot simply hand its starting silver to another (docs/economy.md#market-news-and-notes).
     * A port counts when a captain sold a good there at a profit before ever buying that good there. Buying a
     * batch raises the price, so one unit sold straight back can show a profit although the round trip loses.
     */
    private function requireTrader(int $user): void
    {
        $needed = $this->rules['noteBuyerSalePorts'];
        $sold = (int) $this->db->fetchOne("SELECT COUNT(DISTINCT port) FROM (
            SELECT JSON_VALUE(r.response, '$.settlementId') AS port, JSON_VALUE(r.response, '$.commodity') AS good,
                   MIN(CASE WHEN JSON_VALUE(r.response, '$.side') = 'sell' AND JSON_VALUE(r.response, '$.profit') > 0 THEN r.id END) AS sold,
                   MIN(CASE WHEN JSON_VALUE(r.response, '$.side') = 'buy' THEN r.id END) AS bought
            FROM captain c JOIN action_receipt r ON r.captain_id = c.id AND r.command = 'market'
            WHERE c.user_id = ? GROUP BY r.captain_id, port, good
            HAVING sold IS NOT NULL AND (bought IS NULL OR sold < bought)) carried", [$user]);
        if ($sold < $needed) {
            throw new MarketRefusal('note_trade_first', \sprintf('To pay for notes, first sell at a profit in %d different ports (%d so far). Goods a captain has already bought in a port do not count there. Gifts are open to everyone.', $needed, $sold));
        }
    }

    private function countSale(int $owner, string $side, int $limit, int $ms): void
    {
        $day = intdiv($ms, 86400000);
        $raw = $this->db->fetchOne('SELECT note_counts FROM fleet_standing WHERE user_id=? FOR UPDATE', [$owner]);
        $counts = $raw ? json_decode((string) $raw, true, 4, JSON_THROW_ON_ERROR) : [];
        if (($counts['day'] ?? null) !== $day) {
            $counts = ['day' => $day, 'sold' => 0, 'bought' => 0];
        }
        if (++$counts[$side] > $limit) {
            throw new MarketRefusal('note_'.$side.'_limit', 'Daily note limit reached. Try again after midnight UTC.');
        }
        $this->db->update('fleet_standing', ['note_counts' => json_encode($counts, JSON_THROW_ON_ERROR)], ['user_id' => $owner]);
    }
}
