<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Admin\CaptainStores;
use App\Captain\CaptainRoster;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\LedgerAudit;
use App\Kraken\Schedule;
use App\Market\MarketBook;
use App\Market\MarketNotes;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\Market\Tavern;
use App\Movement\Actor;
use App\Movement\MovementData;
use App\Movement\MovementService;
use App\Movement\Shipping;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class MarketNotesTest extends WebCase
{
    use ClockSensitiveTrait;

    private const PORT = 'gn-3164603';
    private const NOW = 1797163200000;

    private function sailor(string $name): Actor
    {
        $user = $this->user($name);
        $id = static::getContainer()->get(CaptainRoster::class)->commission($user, $name, self::PORT);
        $actor = Actor::captain((int) $user->getId(), $id);
        static::getContainer()->get(MovementService::class)->join($actor, 'sea:mediterranean', 'hero-merchant');

        return $actor;
    }

    private function book(): MarketBook
    {
        return static::getContainer()->get(MarketBook::class);
    }

    /** @return array{commandId:string,epoch:int,seller:int,offerId:string} */
    private function offer(Actor $seller, int $price = 100, string $port = self::PORT): array
    {
        $notes = static::getContainer()->get(MarketNotes::class);
        $receipt = $notes->send((int) $seller->userId, (int) $seller->captainId, ['commandId' => bin2hex(random_bytes(12)), 'epoch' => 1, 'recipient' => 'Receiver', 'priceMinor' => $price, 'port' => $port]);

        return ['commandId' => bin2hex(random_bytes(12)), 'epoch' => 1, 'seller' => (int) $seller->captainId, 'offerId' => $receipt['offerId']];
    }

    private function refused(string $reason, callable $fn): void
    {
        try {
            $fn();
            self::fail('Expected '.$reason);
        } catch (MarketRefusal $e) {
            self::assertSame($reason, $e->reason);
        }
    }

    /** @return list<string> ports near home where this fleet has bought nothing */
    private function away(): array
    {
        return array_values(array_diff($this->book()->seeds(self::PORT), [self::PORT]));
    }

    /**
     * Receipts of sales away from home, the evidence that lets an account pay for notes. No silver or cargo moves.
     *
     * @param list<string>|null $ports three of them unless given
     */
    private function tradeRecord(int $captain, ?array $ports = null, ?int $profit = 500): void
    {
        $store = static::getContainer()->get(CaptainStore::class);
        foreach ($ports ?? array_slice($this->away(), 0, 3) as $port) {
            $key = CommandKey::of('fixture-sale-'.bin2hex(random_bytes(8)), 'market', []);
            $store->insertReceipt($captain, $key, 'market', ['settlementId' => $port, 'commodity' => 'grain', 'side' => 'sell', 'profit' => $profit], 0, new \DateTimeImmutable('now', new \DateTimeZone('UTC')));
        }
    }

    /** One order through the real market, with the ship lying at that quay. Answers with the profit of a sale. */
    private function order(Actor $actor, string $port, string $good, string $side, int $units): ?int
    {
        $captain = (int) $actor->captainId;
        $quay = (static::getContainer()->get(WorldMap::class)->settlement($port) ?? self::fail($port))['quay'];
        $plan = $this->db()->fetchOne('SELECT plan FROM movement_actor WHERE captain_id = ?', [$captain]);
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY()) WHERE captain_id = ?", [$quay['x'], $quay['z'], $captain]);
        $limit = 'buy' === $side ? ['maxTotal' => 30000] : ['minTotal' => 1];
        $receipt = static::getContainer()->get(MarketService::class)->trade((int) $actor->userId, $captain, $port, bin2hex(random_bytes(12)), ['commodity' => $good, 'side' => $side, 'units' => $units, 'epoch' => 1] + $limit);
        $this->db()->update('movement_actor', ['plan' => $plan], ['captain_id' => $captain]);

        return $receipt['profit'] ?? null;
    }

    /** Carries grain from home and sells one sack at each port. */
    private function carryGrain(Actor $actor, string ...$ports): void
    {
        $this->order($actor, self::PORT, 'grain', 'buy', count($ports));
        // As if it had cost next to nothing, so that every port pays a profit.
        static::getContainer()->get(CaptainStore::class)->setCost((int) $actor->captainId, 'hold', 'grain', count($ports));
        foreach ($ports as $port) {
            self::assertGreaterThan(0, $this->order($actor, $port, 'grain', 'sell', 1));
        }
    }

    public function testOnlyAFleetThatHasTradedCanPayForANote(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $u = (int) $buyer->userId;
        $id = (int) $buyer->captainId;
        $notes = static::getContainer()->get(MarketNotes::class);
        [$first, $second, $third] = $this->away();
        $this->book()->observe($seller->userId, self::PORT, self::NOW + 1);
        // Another account's trades never count, here the seller's own.
        $this->tradeRecord((int) $seller->captainId);
        $order = $this->offer($seller, 10000);
        $refused = function (int $ports) use ($notes, $u, $id, $order): void {
            try {
                $notes->send($u, $id, $order);
                self::fail('A fleet with '.$ports.' ports paid.');
            } catch (MarketRefusal $e) {
                self::assertSame('note_trade_first', $e->reason);
                self::assertStringContainsString('('.$ports.' so far)', $e->getMessage());
            }
        };

        $refused(0);
        foreach ([-500, 0, null] as $profit) {
            $this->tradeRecord($id, profit: $profit);
        }
        $refused(0);
        $this->db()->delete('action_receipt', ['captain_id' => $id, 'command' => 'market']);

        // One cargo sold in parts counts once per port.
        $this->carryGrain($buyer, $first, $first, $first, $second);
        $refused(2);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty LIKE 'note:%'"));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(note_counts) FROM fleet_standing'));
        self::assertCount(1, $notes->inbox($id), 'A refusal leaves the offer open.');

        $this->carryGrain($buyer, $third);
        // A port that counted still counts once the captain buys the same good there.
        $this->order($buyer, $third, 'grain', 'buy', 1);
        self::assertSame(1, $notes->send($u, $id, $order)['entries']);
        // The seller's sales above were receipts alone, which the audit would report.
        $this->db()->delete('action_receipt', ['captain_id' => $seller->captainId, 'command' => 'market']);
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testSellingStraightBackOnTheQuayIsNoTrade(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $id = (int) $buyer->captainId;
        $this->book()->observe($seller->userId, self::PORT, self::NOW + 1);
        $order = $this->offer($seller);
        $this->tradeRecord($id, array_slice($this->away(), 0, 2));
        // A batch walks the price up, so its last unit sells for more than the average cost.
        $this->order($buyer, self::PORT, 'powder', 'buy', 28);
        self::assertGreaterThan(0, $this->order($buyer, self::PORT, 'powder', 'sell', 1));
        $this->refused('note_trade_first', fn () => static::getContainer()->get(MarketNotes::class)->send((int) $buyer->userId, $id, $order));
    }

    public function testANewFleetStillReceivesGifts(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $this->book()->observe($seller->userId, self::PORT, self::NOW + 1);
        $receipt = static::getContainer()->get(MarketNotes::class)->send((int) $buyer->userId, (int) $buyer->captainId, $this->offer($seller, 0));
        self::assertSame(1, $receipt['entries']);
    }

    public function testAgeAndSale(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $book = $this->book();
        $accept = static::getContainer()->get(MarketNotes::class)->send(...);
        $u = (int) $buyer->userId;
        $id = (int) $buyer->captainId;
        $this->carryGrain($buyer, ...array_slice($this->away(), 0, 3));
        $book->observe($u, self::PORT, self::NOW + 1);
        $before = $book->entries($u);
        foreach ([0, 1] as $age) {
            $book->observe($seller->userId, self::PORT, self::NOW + $age);
            $order = $this->offer($seller);
            $this->refused('note_stale', fn () => $accept($u, $id, $order));
            self::assertSame($before, $book->entries($u));
        }
        $this->refused('note_price', fn () => $this->offer($seller, 10001));
        $snapshot = $book->entries($seller->userId)[self::PORT]['snapshot'];
        $grain = $snapshot['grain'];
        $grain['quote']['cause'] = 'The fleet is buying biscuit.';
        $snapshot['grain'] = $grain;
        $book->write((int) $seller->userId, self::PORT, self::NOW + 2, 'hail', 'Swift', $snapshot);
        $order = $this->offer($seller);
        $stand = function (int $sellerScore, int $buyerScore) use ($seller, $u): void {
            $this->db()->update('fleet_standing', ['reputation' => $sellerScore], ['user_id' => $seller->userId]);
            $this->db()->update('fleet_standing', ['reputation' => $buyerScore], ['user_id' => $u]);
        };
        // A neutral fleet deals with either side. Only Merchants and Pirates refuse each other.
        foreach ([[-15, 0], [0, -15], [15, 0], [0, 15], [-14, 14], [0, 0]] as $scores) {
            $stand(...$scores);
            $order = $this->offer($seller);
        }
        foreach ([[-15, 15], [15, -15]] as $scores) {
            $stand(...$scores);
            $this->refused('note_faction', fn () => $this->offer($seller));
            $this->refused('note_faction', fn () => $accept($u, $id, $order));
        }
        $stand(0, 0);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty LIKE 'note:%'"));
        $receipt = $accept($u, $id, $order);
        self::assertSame($receipt, $accept($u, $id, $order));
        self::assertSame([-100, 100], array_map('intval', $this->db()->fetchFirstColumn("SELECT delta FROM ledger_entry WHERE counterparty LIKE 'note:%' ORDER BY delta")));
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM audit_event WHERE type='account.note_sale'"));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $entry = $book->entries($u)[self::PORT];
        self::assertSame($snapshot, $entry['snapshot']);
        self::assertSame(1, static::getContainer()->get(\App\Market\MarketActivity::class)->report($u, intdiv(self::NOW, 1000), 45)['note']);
        self::assertSame(['shared', 'Bianca', self::NOW + 2], [$entry['source'], $entry['sourceRef'] ?? null, $entry['observedAt']]);
    }

    public function testWholeBookAndDailyLimits(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $book = $this->book();
        $ports = $book->seeds(self::PORT);
        $accept = static::getContainer()->get(MarketNotes::class)->send(...);
        $u = (int) $buyer->userId;
        $id = (int) $buyer->captainId;
        $this->tradeRecord($id);
        foreach ($ports as $i => $port) {
            $book->observe($seller->userId, $port, self::NOW + 2 + $i);
            $book->observe($u, $port, self::NOW + 3);
        }
        $before = $book->entries($seller->userId);
        $receipt = $accept($u, $id, $this->offer($seller, 0, '*'));
        self::assertSame(3, $receipt['entries']);
        self::assertSame($before, $book->entries($seller->userId));
        foreach ($ports as $i => $port) {
            self::assertSame($i > 1 ? 'shared' : 'docked', $book->entries($u)[$port]['source']);
        }
        for ($i = 1; $i <= 10; ++$i) {
            $book->observe($seller->userId, self::PORT, self::NOW + 5 + $i);
            $accept($u, $id, $this->offer($seller));
        }
        $book->observe($seller->userId, self::PORT, self::NOW + 20);
        $this->refused('note_sold_limit', fn () => $accept($u, $id, $this->offer($seller)));
        $third = $this->sailor('Carlo');
        $book->observe($third->userId, self::PORT, self::NOW + 21);
        $this->refused('note_bought_limit', fn () => $accept($u, $id, $this->offer($third)));
        self::assertSame(1, $accept($u, $id, $this->offer($third, 0))['entries']);
    }

    public function testInsufficientBuyerPurseRollsBackNoteSaleWithoutAuditOrLedger(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyerUser = $this->user('Receiver');
        $this->fundBank($buyerUser);
        $roster = static::getContainer()->get(CaptainRoster::class);
        // The whole fleet's trades count, whichever captain pays.
        $this->tradeRecord($roster->commission($buyerUser, 'Admiral Receiver', self::PORT));
        $secondId = $roster->commission($buyerUser, 'Broke Mate', self::PORT);
        static::getContainer()->get(CaptainStores::class)->set($this->user('Harbour Master', admin: true), $buyerUser, $secondId, 0, 0, []);
        $buyer = Actor::captain((int) $buyerUser->getId(), $secondId);
        static::getContainer()->get(MovementService::class)->join($buyer, 'sea:mediterranean', 'hero-merchant');

        $book = $this->book();
        $book->observe($seller->userId, self::PORT, self::NOW + 5);
        $before = $book->entries($buyerUser->getId());
        $notes = static::getContainer()->get(MarketNotes::class);
        $offerReceipt = $notes->send((int) $seller->userId, (int) $seller->captainId, [
            'commandId' => bin2hex(random_bytes(12)), 'epoch' => 1, 'recipient' => 'Broke Mate', 'priceMinor' => 100, 'port' => self::PORT,
        ]);
        $order = ['commandId' => bin2hex(random_bytes(12)), 'epoch' => 1, 'seller' => (int) $seller->captainId, 'offerId' => $offerReceipt['offerId']];

        $purses = fn () => $this->db()->fetchAllKeyValue('SELECT id, purse_minor FROM captain ORDER BY id');
        $balances = $purses();
        $this->refused('insufficient_balance', fn () => $notes->send((int) $buyer->userId, (int) $buyer->captainId, $order));
        self::assertSame($balances, $purses());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM action_receipt WHERE command_id IN (?, ?)', [$order['commandId'], 'server:note:'.$offerReceipt['offerId']]));
        self::assertSame($before, $book->entries($buyerUser->getId()));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty LIKE 'note:%'"));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM audit_event WHERE type = 'account.note_sale'"));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(note_counts) FROM fleet_standing'));
        self::assertCount(1, $notes->inbox($secondId), 'Failed payment must leave the offer open.');
    }

    public function testNamedCaptainNotePreservesSourceRefAcrossMarketEndpoints(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $sellerUser = $this->user('Fleet Owner');
        $this->fundBank($sellerUser);
        $roster = static::getContainer()->get(CaptainRoster::class);
        $roster->commission($sellerUser, 'Fleet Owner', self::PORT);
        $secondId = $roster->commission($sellerUser, 'Second Scout', self::PORT);
        $seller = Actor::captain((int) $sellerUser->getId(), $secondId);
        static::getContainer()->get(MovementService::class)->join($seller, 'sea:mediterranean', 'hero-merchant');

        $buyerUser = $this->user('Note Reader');
        $buyerId = $roster->commission($buyerUser, 'Note Reader', self::PORT);
        $buyer = Actor::captain((int) $buyerUser->getId(), $buyerId);
        static::getContainer()->get(MovementService::class)->join($buyer, 'sea:mediterranean', 'hero-merchant');

        $remote = 'gn-3181402';
        $this->book()->observe($sellerUser->getId(), $remote, self::NOW + 10);
        $notes = static::getContainer()->get(MarketNotes::class);
        $offerReceipt = $notes->send((int) $seller->userId, (int) $seller->captainId, [
            'commandId' => bin2hex(random_bytes(12)), 'epoch' => 1, 'recipient' => 'Note Reader', 'priceMinor' => 0, 'port' => $remote,
        ]);
        $inbox = $notes->inbox($buyerId);
        self::assertSame('Second Scout', $inbox[0]['name']);

        $notes->send((int) $buyer->userId, (int) $buyer->captainId, [
            'commandId' => bin2hex(random_bytes(12)), 'epoch' => 1, 'seller' => $secondId, 'offerId' => $offerReceipt['offerId'],
        ]);

        $this->client->loginUser($buyerUser);
        $this->client->request('GET', '/api/v1/markets/'.$remote);
        self::assertResponseIsSuccessful();
        $board = $this->json()['board'];
        self::assertSame('Second Scout', $board['sourceRef'] ?? null);
        self::assertSame('Second Scout', $board['quotes']['grain']['sourceRef'] ?? null);

        $this->client->request('GET', '/api/v1/markets/product/grain?ports='.$remote);
        self::assertResponseIsSuccessful();
        self::assertSame('Second Scout', $this->json()['offers'][0]['sourceRef'] ?? null);

        $this->client->request('GET', '/api/v1/markets/product/grain/survey');
        self::assertResponseIsSuccessful();
        $byPort = array_column($this->json()['offers'], null, 'port');
        self::assertSame('Second Scout', $byPort[$remote]['sourceRef'] ?? null);

        $this->client->request('GET', '/api/v1/markets/'.self::PORT.'/leads');
        self::assertResponseIsSuccessful();
        $foundRef = false;
        foreach ($this->json()['leads']['buy'] as $buyers) {
            foreach ($buyers as $candidate) {
                if ($remote === $candidate['port']) {
                    self::assertSame('Second Scout', $candidate['sourceRef'] ?? null);
                    $foundRef = true;
                }
            }
        }
        self::assertTrue($foundRef, 'Shared remote port should carry sourceRef in trade leads.');
    }

    public function testPaidBundleRollsBackWhenBuyerDocksAfterOffer(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $this->tradeRecord((int) $buyer->captainId);
        $book = $this->book();
        $ports = $book->seeds(self::PORT);
        sort($ports);
        foreach ($ports as $port) {
            $book->observe($seller->userId, $port, self::NOW + 1);
        }
        $order = $this->offer($seller, 100, '*');
        $book->observe($buyer->userId, $ports[3], self::NOW + 2);
        $before = $book->entries($buyer->userId);
        $notes = static::getContainer()->get(MarketNotes::class);
        $this->refused('note_stale', fn () => $notes->send((int) $buyer->userId, (int) $buyer->captainId, $order));
        self::assertSame($before, $book->entries($buyer->userId));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty LIKE 'note:%'"));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(note_counts) FROM fleet_standing'));
    }

    public function testPositionRecheckedAfterOffer(): void
    {
        $seller = $this->sailor('Bianca');
        $buyer = $this->sailor('Receiver');
        $order = $this->offer($seller);
        $actor = (int) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE captain_id=?', [$buyer->captainId]);
        $this->moveToIonian($actor);
        $this->expectException(\App\Movement\MovementException::class);
        static::getContainer()->get(MarketNotes::class)->send((int) $buyer->userId, (int) $buyer->captainId, $order);
    }

    public function testMerchantDepartureAndReplay(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $actor = $this->sailor('Bianca');
        $pose = static::getContainer()->get(MovementData::class)->spawn();
        $movement = static::getContainer()->get(MovementService::class);
        foreach (static::getContainer()->get(Shipping::class)->nearbyFleet($pose, self::NOW) as $entry) {
            if ($entry['range'] > 1500 || 'Merchants' !== $entry['ship']['faction']) {
                continue;
            }
            $target = -$entry['ship']['id'];
            $start = $entry['plan']['startMs'];
            $trip = $entry['lane']['trip'];
            $back = self::NOW - $start >= $trip;
            $port = $entry['lane'][$back ? 'b' : 'a'];
            $this->db()->delete('market_book_entry', ['account_id' => $actor->userId]);
            $signals = static::getContainer()->get(\App\Faction\SignalService::class);
            $signals->standing((int) $actor->userId, true);
            $this->db()->update('fleet_standing', ['reputation' => -15], ['user_id' => $actor->userId]);
            $movement->hail($actor, 1, $target);
            self::assertSame([], $this->book()->entries($actor->userId));
            $this->db()->update('fleet_standing', ['reputation' => 0], ['user_id' => $actor->userId]);
            $departure = $start + ($back ? $trip : 0);
            foreach (\App\Market\FoodStores::IDS as $good) {
                $this->db()->insert('port_stock', ['settlement_id' => $port, 'commodity_id' => $good, 'tick' => intdiv($departure, 1800000), 'units' => 0, 'reserve_units' => 100, 'recovery_units' => 0]);
            }
            $reply = $movement->hail($actor, 1, $target);
            self::assertSame('New entry', $reply['bookChange'] ?? null);
            self::assertSame(['port' => $port, 'observedAt' => $departure], $reply['departure'] ?? null);
            self::assertStringContainsString('Famished when we left', $reply['news'] ?? '');
            $row = $this->book()->entries($actor->userId)[$port];
            self::assertSame('hail', $row['source']);
            self::assertSame($start + ($back ? $trip : 0), $row['observedAt']);
            self::assertSame('No newer news.', $movement->hail($actor, 1, $target)['news'] ?? null);
            $this->book()->observe($actor->userId, $port, self::NOW + 1);
            $own = $this->book()->entries($actor->userId);
            $movement->hail($actor, 1, $target);
            self::assertSame($own, $this->book()->entries($actor->userId));

            return;
        }
        self::fail('Missing Venice merchant');
    }

    public function testRumoursUseOnlyThisAccountsObservedStock(): void
    {
        static::mockTime('@'.intdiv(self::NOW, 1000));
        $owner = (int) $this->user('Reader')->getId();
        $other = (int) $this->user('Other')->getId();
        $book = $this->book();
        $port = $book->seeds(self::PORT)[1];
        $book->observe($owner, $port, self::NOW);
        $grain = $book->entries($owner)[$port]['snapshot']['grain'];
        $grain['quote']['stockBand'] = 'scarce';
        $grain['quote']['cause'] = 'The harvest failed.';
        $book->write($owner, $port, self::NOW + 1, 'hail', 'Swift', ['grain' => $grain]);
        $tavern = static::getContainer()->get(Tavern::class);
        // A public sighting is audible to both accounts. Only the reader
        // who observed Piran's grain shortage hears the private report.
        $public = $tavern->hear(self::PORT, $other);
        self::assertStringNotContainsString('Piran', implode(' ', $public));
        $heard = array_values(array_diff($tavern->hear(self::PORT, $owner), $public));
        self::assertCount(1, $heard);
        self::assertStringContainsString('Piran', $heard[0]);
        self::assertStringContainsString('grain', $heard[0]);
        self::assertMatchesRegularExpression('/short of|shortage of|running low on|hard to find/', $heard[0]);
        self::assertStringEndsWith(' The harvest failed.', $heard[0]);
    }

    public function testOnlyLocalTavernsSpeakOfTheKrakenAndABeatenOneIsQuietWhileItRests(): void
    {
        $schedule = static::getContainer()->get(Schedule::class);
        $window = $schedule->window(63000);
        $nearby = match ($window['name']) {
            'Northern Adriatic' => self::PORT,
            'Ionian Sea' => 'gn-2525505',
            'Gulf of Lion' => 'gn-3129007',
            'Cretan Sea' => 'gn-253305',
            default => self::fail('Select a nearby tavern for '.$window['name']),
        };
        $far = self::PORT === $nearby ? 'gn-3129007' : self::PORT;
        $clock = static::mockTime('@'.intdiv($window['startsMs'], 1000));
        $tavern = static::getContainer()->get(Tavern::class);
        $account = (int) $this->user('Lookout')->getId();
        self::assertStringContainsString('A Kraken is hunting in the '.$window['name'].' until ', $tavern->hear($nearby, $account)[0] ?? '');
        self::assertStringNotContainsString('Kraken', implode(' ', $tavern->hear($far, $account)));
        $this->db()->insert('encounter', [
            'starts_ms' => $window['startsMs'], 'ends_ms' => $window['endsMs'],
            'resolved_ms' => $window['startsMs'], 'state' => '{"result":"victory"}',
        ]);
        self::assertStringNotContainsString('Kraken', implode(' ', $tavern->hear($nearby, $account)));
        $clock->sleep($schedule->rules['restMs'] / 1000);
        self::assertStringContainsString('Kraken', $tavern->hear($nearby, $account)[0] ?? '');
    }

    public function testTavernHasNoPrices(): void
    {
        $rules = new \App\Market\MarketRules(dirname(__DIR__, 3).'/shared/data');
        $events = $rules->events();
        $event = $events->between(990000, 991000)[0];
        $port = $events->ports($event['region'])[0];
        $tavern = static::getContainer()->get(Tavern::class);
        $lines = $tavern->eventsAt($port, $event['start'] - 24, $rules);
        $region = $events->regionName($event['region']);
        self::assertStringContainsString($region, implode(' ', $lines));
        self::assertStringNotContainsString($region, implode(' ', $tavern->eventsAt($port, $event['start'] - 25, $rules)));
        self::assertStringNotContainsString($region, implode(' ', $tavern->eventsAt($port, $event['end'], $rules)));
        self::assertNotEmpty($lines);
        self::assertLessThanOrEqual(3, count($lines));
        self::assertDoesNotMatchRegularExpression('/[0-9]/', implode(' ', $lines));
    }

    #[SkipDatabaseRollback]
    public function testTwoConnectionsRaceForLastPurchase(): void
    {
        $db = $this->db();
        $actors = [];
        try {
            $actors[] = $buyer = $this->sailor('Receiver');
            $actors[] = $first = $this->sailor('Bianca');
            $actors[] = $second = $this->sailor('Carlo');
            $id = (int) $buyer->userId;
            $b = (int) $buyer->captainId;
            $this->tradeRecord($b);
            $ms = (int) (new \DateTimeImmutable())->format('Uv');
            $this->book()->observe($first->userId, self::PORT, $ms + 1);
            $this->book()->observe($second->userId, self::PORT, $ms + 2);
            $one = $this->offer($first);
            $order = $this->offer($second);
            $db->update('fleet_standing', ['note_counts' => json_encode(['day' => intdiv($ms, 86400000), 'bought' => 9, 'sold' => 0], JSON_THROW_ON_ERROR)], ['user_id' => $id]);
            $db->beginTransaction();
            static::getContainer()->get(MarketNotes::class)->send($id, $b, $one);
            $worker = <<<'WORKER'
                require 'tests/bootstrap.php';
                $kernel = new App\Kernel('test', true);
                $kernel->boot();
                $container = $kernel->getContainer()->get('test.service_container');
                echo $container->get('doctrine.dbal.default_connection')->fetchOne('SELECT CONNECTION_ID()'), "\n";
                try {
                    $container->get(App\Market\MarketNotes::class)->send((int) $argv[1], (int) $argv[2], json_decode($argv[3], true));
                } catch (App\Market\MarketRefusal $e) {
                    echo $e->reason;
                }
                WORKER;
            $process = proc_open([PHP_BINARY, '-r', $worker, (string) $id, (string) $b, json_encode($order, \JSON_THROW_ON_ERROR)], [1 => ['pipe', 'w']], $pipes);
            self::assertIsResource($process);
            try {
                $connection = (int) fgets($pipes[1]);
                $until = microtime(true) + 1;
                do {
                    $query = $db->fetchOne('SELECT INFO FROM information_schema.PROCESSLIST WHERE ID = ?', [$connection]);
                    if (str_contains((string) $query, 'fleet_standing')) {
                        break;
                    }
                    usleep(1000);
                } while (microtime(true) < $until);
                self::assertStringContainsString('fleet_standing', (string) $query);
                $db->commit();
                self::assertSame('note_bought_limit', stream_get_contents($pipes[1]));
            } finally {
                fclose($pipes[1]);
                proc_close($process);
            }
            self::assertSame(10, (int) $db->fetchOne("SELECT JSON_VALUE(note_counts, '$.bought') FROM fleet_standing WHERE user_id=?", [$id]));
            self::assertSame(1, (int) $db->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE captain_id=? AND counterparty LIKE 'note:%'", [$b]));
        } finally {
            if ($db->isTransactionActive()) {
                $db->rollBack();
            }
            foreach ($actors as $actor) {
                $db->delete('audit_event', ['subject_id' => $actor->userId]);
                $db->delete('audit_event', ['actor_id' => $actor->userId, 'type' => 'market.activity']);
                $db->delete('user_account', ['id' => $actor->userId]);
            }
            if (isset($one)) {
                $db->executeStatement("DELETE FROM audit_event WHERE type='account.note_sale' AND JSON_VALUE(context, '$.offerId')=?", [$one['offerId']]);
            }
        }
    }
}
