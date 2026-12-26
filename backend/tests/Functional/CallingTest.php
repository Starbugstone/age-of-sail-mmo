<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Calling\Boards;
use App\Calling\CallingRecord;
use App\Calling\CallingRules;
use App\Calling\TaskState;
use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Log\LogRules;
use App\Log\LogStore;
use App\Migrations\Version20261224100000;
use App\Movement\MovementService;
use App\Tests\ParallelWorkers;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/**
 * Commissions and traits (docs/commissions.md): the server draws the papers, moves them on from what
 * it saw itself, pays once and decides which traits a captain carries.
 *
 * @phpstan-import-type Offer from TaskState
 * @phpstan-import-type Task from TaskState
 */
final class CallingTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/captain/calling';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const NOON = '2026-12-24 12:10:00 UTC';
    private const VENICE = 'gn-3164603';

    private int $orders = 0;

    protected function setUp(): void
    {
        parent::setUp();
        static::mockTime(self::NOON);
    }

    private function sailor(string $name = 'Marco'): int
    {
        $this->client->loginUser($this->user($name));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$this->json()['plan']['actorId']]);
        $this->client->request('GET', '/api/v1/captain/log');
        self::assertResponseIsSuccessful();

        return $captain;
    }

    /**
     * The first paper of this work on any board now.
     *
     * @return Offer
     */
    private static function paper(string $work): array
    {
        $boards = static::getContainer()->get(Boards::class);
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        foreach (static::getContainer()->get(WorldMap::class)->settlements() as $id => $town) {
            foreach ($boards->at($id, $now) as $offer) {
                if ($offer['work'] === $work) {
                    return $offer;
                }
            }
        }
        self::fail('No board has '.$work.'.');
    }

    /** @param array<string,string> $pin the header that names the tab's captain */
    private function dock(string $port, int $epoch = 1, array $pin = []): void
    {
        $town = static::getContainer()->get(WorldMap::class)->settlement($port) ?? self::fail($port);
        $berth = MovementService::harbourSpawn($town['harbour'], $town['quay']);
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $this->db()->executeStatement(
            "UPDATE movement_actor SET town_walk = NULL, lease_until_ms = ?, plan_end_ms = ?, plan = JSON_SET(plan, '$.t0', CAST(? AS SIGNED), '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY())",
            [$now + 60000, $now + 60000, $now, $berth->x, $berth->z],
        );
        $this->postJson('/api/v1/movement/dock/'.$port, ['epoch' => $epoch], $pin);
        self::assertResponseIsSuccessful((string) $this->client->getResponse()->getContent());
    }

    /**
     * @param array<string,mixed> $edit
     *
     * @return array<string,mixed> the answer
     */
    private function order(string $action, array $edit = [], ?string $refused = null): array
    {
        // The page names the paper it shows, and the end it was told to hand over.
        $hand = static::getContainer()->get(LogStore::class)->callingOf((int) $this->db()->fetchOne('SELECT MAX(captain_id) FROM captain_log'))['task']->now;
        $shown = \in_array($action, ['choose', 'finish', 'drop'], true) ? ['offer' => $hand['key'] ?? '', 'end' => $hand['end'] ?? 0] : [];
        $this->postJson(self::API, ['commandId' => \sprintf('calling-order-%04d', ++$this->orders), 'epoch' => 1, 'action' => $action, ...$shown, ...$edit]);
        $answer = $this->json();
        self::assertSame($refused, $answer['error']['message'] ?? null, (string) $this->client->getResponse()->getContent());

        return $answer;
    }

    /** @return array<string,mixed> the market's answer */
    private function trade(string $port, string $good, int $units, string $side): array
    {
        $this->postJson('/api/v1/markets/'.$port, ['commandId' => \sprintf('calling-trade-%04d', ++$this->orders), 'epoch' => 1, 'commodity' => $good, 'side' => $side, 'units' => $units, 'buy' === $side ? 'maxTotal' : 'minTotal' => 'buy' === $side ? 30000 : 1]);
        self::assertResponseIsSuccessful((string) $this->client->getResponse()->getContent());

        return $this->json();
    }

    private function purse(int $captain): int
    {
        return (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]);
    }

    private function hold(int $captain, TaskState $task): void
    {
        static::getContainer()->get(LogStore::class)->saveTask($captain, $task);
    }

    /** @param array<string,int> $xp */
    private function experience(int $captain, array $xp): void
    {
        $this->db()->update('captain', ['calling' => json_encode(new CallingRecord(1, $xp), \JSON_THROW_ON_ERROR)], ['id' => $captain]);
    }

    private function audit(): void
    {
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testACargoIsSoldTheEndIsChosenAndThePatronPaysOnce(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('first-cargo');
        ['home' => $home, 'there' => $there, 'good' => $good, 'key' => $key] = $paper;
        self::assertNotNull($good);
        $this->client->request('GET', self::API.'?port='.$home);
        $calling = $this->json()['calling'];
        self::assertNull($calling['task']['now']);
        self::assertContains($paper, $calling['board']);
        self::assertSame([], $calling['record']['traits']);

        $this->dock($home);
        $taken = $this->order('take', ['offer' => $key]);
        self::assertSame($key, $taken['calling']['task']['now']['key']);
        self::assertSame(30000, $this->purse($captain), 'Taking a paper costs nothing.');
        $this->order('take', ['offer' => $key], 'One commission at a time. Finish or give up the one in hand.');
        $this->order('finish', [], 'There is still something to do first.');
        $this->order('choose', ['end' => 0], 'There is nothing to decide now.');

        $needed = static::getContainer()->get(CallingRules::class)->needed($paper, 'sell');
        $this->trade($home, $good, $needed + 2, 'buy');
        self::assertArrayNotHasKey('calling', $this->trade($home, $good, 1, 'sell'), 'Sold in the wrong town.');
        $this->dock($there);
        self::assertSame($needed - 1, $this->trade($there, $good, $needed - 1, 'sell')['calling']['task']['now']['count']);
        self::assertSame(1, $this->trade($there, $good, 1, 'sell')['calling']['task']['now']['leg']);
        self::assertArrayNotHasKey('calling', $this->trade($there, $good, 1, 'sell'), 'The leg is done.');

        $this->order('finish', [], 'There is still something to do first.');
        $this->order('choose', ['end' => 0]);
        $this->order('choose', ['end' => 1], 'There is nothing to decide now.');
        $purse = $this->purse($captain);
        $paid = $this->order('finish');
        self::assertGreaterThan(0, $paid['receipt']['total']);
        self::assertSame($purse + $paid['receipt']['total'], $this->purse($captain));
        self::assertNull($paid['calling']['task']['now']);
        self::assertSame(['oriana' => 1], $paid['calling']['record']['regard']);
        self::assertSame(['trader'], array_keys($paid['calling']['record']['xp']));
        self::assertContains('patron', array_column($paid['log']['entries'], 0));

        $this->postJson(self::API, ['commandId' => \sprintf('calling-order-%04d', $this->orders), 'epoch' => 1, 'action' => 'finish', 'offer' => $key]);
        self::assertSame($paid['receipt'], $this->json()['receipt'], 'A lost reply is answered again.');
        self::assertSame($paid['calling'], $this->json()['calling'], 'With what is true now.');
        $this->postJson(self::API, ['commandId' => \sprintf('calling-order-%04d', $this->orders), 'epoch' => 1, 'action' => 'drop']);
        self::assertSame('idempotency_conflict', $this->errorCode());
        self::assertSame($purse + $paid['receipt']['total'], $this->purse($captain));
        $this->order('finish', [], 'No commission in hand.');

        $this->dock($home);
        $this->order('take', ['offer' => $key], 'That paper is no longer on the board.');
        $this->audit();
    }

    public function testAPlaceSeenByTheLookoutMovesTheCommissionOnAndTheWrongPortPaysNothing(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('coast-drawing');
        $this->dock($paper['home']);
        $this->order('take', ['offer' => $paper['key']]);
        // The page may say what it likes: only the lookout's own report counts.
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'look' => true]);
        self::assertArrayNotHasKey('calling', $this->json());
        $pos = static::getContainer()->get(LogRules::class)->places()[$paper['there']] ?? (static::getContainer()->get(WorldMap::class)->settlement($paper['there']) ?? self::fail($paper['there']))['pos'];
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $this->db()->executeStatement(
            "UPDATE movement_actor SET town_walk = NULL, lease_until_ms = ?, plan_end_ms = ?, plan = JSON_SET(plan, '$.t0', CAST(? AS SIGNED), '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY(), '$.wind.sea', 'breeze')",
            [$now + 60000, $now + 60000, $now, $pos['x'], $pos['z']],
        );
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'look' => true]);
        self::assertSame(1, $this->json()['calling']['task']['now']['leg'] ?? null, (string) $this->client->getResponse()->getContent());
        // The decision may be made at sea; the silver waits on the right quay.
        $this->order('choose', ['end' => 1]);
        $this->order('finish', [], 'Dock at a town first.');
        $this->dock(self::VENICE === $paper['near'] ? $paper['home'] : self::VENICE);
        $purse = $this->purse($captain);
        $this->order('finish', [], 'This is not where it is expected.');
        self::assertSame($purse, $this->purse($captain));
        $this->dock($paper['near'] ?? self::fail());
        $receipt = $this->order('finish')['receipt'];
        self::assertSame($purse + $receipt['total'], $this->purse($captain));
        $this->audit();
    }

    /** The last crew may answer a hail while she already lies where the paper goes next. */
    public function testAPortSheAlreadyLiesInCountsWhenTheErrandComesToIt(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('shoal-talk');
        $this->dock($paper['there']);
        $this->hold($captain, new TaskState(5, [...$paper, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => null]));
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'look' => true]);
        self::assertSame(2, $this->json()['calling']['task']['now']['leg'] ?? null, (string) $this->client->getResponse()->getContent());
    }

    public function testNothingIsLostByGivingUpOrStayingAway(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('rope-samples');
        $this->dock($paper['home']);
        $this->order('take', ['offer' => $paper['key']]);
        $purse = $this->purse($captain);
        $this->order('drop');
        self::assertNull($this->json()['calling']['task']['now']);
        self::assertSame($purse, $this->purse($captain));
        $this->order('drop', [], 'No commission in hand.');
        $this->order('take', ['offer' => $paper['key']]);

        // Weeks later the paper has long left the board, but not the captain's pocket.
        static::mockTime('2027-02-01 12:00:00 UTC');
        $this->client->request('GET', self::API.'?port='.$paper['home']);
        self::assertSame($paper['key'], $this->json()['calling']['task']['now']['key']);
        self::assertNotContains($paper['key'], array_column($this->json()['calling']['board'], 'key'));
        $this->dock($paper['there']);
        self::assertSame(1, $this->json()['calling']['task']['now']['leg']);
        $this->order('choose', ['end' => 1]);
        $this->order('finish');
        self::assertSame([], (array) $this->json()['calling']['record']['taken']);
        self::assertSame([], (array) $this->json()['calling']['record']['regard'], 'Nobody was pleased or hurt.');
        $this->audit();
    }

    public function testAReloadAReconnectAndALateRetryPayOnce(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('rope-samples');
        $this->dock($paper['home']);
        $this->order('take', ['offer' => $paper['key']]);
        $rejoin = function (int $epoch): void {
            $this->postJson('/api/v1/movement/join', self::JOIN);
            self::assertSame($epoch, $this->json()['plan']['epoch'] ?? $this->json()['epoch'] ?? null);
        };
        $rejoin(2);
        $this->client->request('GET', self::API);
        self::assertSame([$paper['key'], 0], [$this->json()['calling']['task']['now']['key'], $this->json()['calling']['task']['now']['leg']]);
        $this->dock($paper['there'], 2);
        $this->order('choose', ['end' => 1, 'epoch' => 2]);
        $rejoin(3);
        $this->client->request('GET', self::API);
        self::assertSame(1, $this->json()['calling']['task']['now']['end'], 'The choice stands after a reload.');
        $this->dock($paper['there'], 3);
        $this->postJson(self::API, ['commandId' => 'calling-old-tab-01', 'epoch' => 2, 'action' => 'finish', 'offer' => $paper['key'], 'end' => 1]);
        self::assertResponseStatusCodeSame(409, 'The tab from before the reload.');

        $purse = $this->purse($captain);
        $finish = ['commandId' => 'calling-lost-reply', 'epoch' => 3, 'action' => 'finish', 'offer' => $paper['key'], 'end' => 1];
        $this->postJson(self::API, $finish);
        ['receipt' => ['total' => $total], 'calling' => $told] = $this->json();
        $this->postJson(self::API, $finish);
        self::assertSame($total, $this->json()['receipt']['total'], 'The reply was lost and is answered again.');
        self::assertSame($told, $this->json()['calling'], 'And the page hears that the commission is over.');
        $rejoin(4);
        $this->dock($paper['there'], 4);
        // The page asks again after it reconnected, on the same quay and with its new epoch.
        foreach ([$finish, ['epoch' => 4] + $finish] as $late) {
            $this->postJson(self::API, $late);
            self::assertSame($total, $this->json()['receipt']['total'] ?? null, 'The same order, whatever her epoch is now.');
        }
        $this->postJson(self::API, ['epoch' => 4, 'commandId' => 'calling-new-command'] + $finish);
        self::assertSame('calling_refused', $this->errorCode());
        self::assertSame($purse + $total, $this->purse($captain));
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE captain_id = ? AND counterparty LIKE 'patron:%'", [$captain]));
        $this->audit();
    }

    /**
     * This paper with its errand done.
     *
     * @param Offer $offer
     *
     * @return Task
     */
    private static function turning(array $offer, ?int $end): array
    {
        return [...$offer, 'leg' => 2, 'count' => 0, 'crews' => [], 'end' => $end];
    }

    public function testAnOldTabCannotTouchTheNextPaper(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('rope-samples');
        $this->dock($paper['home']);
        $other = array_values(array_filter(static::getContainer()->get(Boards::class)->at($paper['home'], (int) static::getContainer()->get('clock')->now()->format('Uv')), static fn (array $o): bool => $o['key'] !== $paper['key']))[0];
        $why = 'The commission in hand has changed. Look again.';

        // One tab still shows the first paper. The other gave it up and has done the errand of the next.
        $this->hold($captain, new TaskState(5, self::turning($other, null)));
        $this->order('drop', ['offer' => $paper['key']], $why);
        $this->order('choose', ['offer' => $paper['key'], 'end' => 1], $why);
        $this->order('drop', ['offer' => ''], $why);
        $this->client->request('GET', self::API);
        self::assertSame([$other['key'], null], [$this->json()['calling']['task']['now']['key'], $this->json()['calling']['task']['now']['end']]);

        $this->order('carry');
        // Nor may a tab whose helm another one has taken decide or drop the paper that is in hand.
        $this->db()->executeStatement('UPDATE movement_actor SET epoch = 2');
        foreach (['choose', 'drop'] as $action) {
            $this->postJson(self::API, ['commandId' => 'calling-lost-helm-'.$action, 'epoch' => 1, 'action' => $action, 'offer' => $other['key'], 'end' => 1]);
            self::assertSame('helm_required', $this->errorCode());
        }
        $this->db()->executeStatement('UPDATE movement_actor SET epoch = 1');

        // Of one paper, the end this tab shows is the end it is paid for.
        $this->hold($captain, new TaskState(6, self::turning($paper, 0)));
        $purse = $this->purse($captain);
        $this->order('finish', ['end' => 1], $why);
        self::assertSame($purse, $this->purse($captain));
        $this->order('finish');
        self::assertGreaterThan($purse, $this->purse($captain));
        $this->audit();
    }

    public function testBothTraitsOfAPairNeverWorkInOneVisit(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('first-cargo');
        ['home' => $home, 'there' => $there, 'good' => $good] = $paper;
        $this->experience($captain, ['trader' => 24, 'explorer' => 24]);
        $this->dock($home);
        $this->order('carry', ['traits' => ['tight-stowage', 'keen-buyer']]);
        $this->order('carry', ['traits' => ['tight-stowage', 'fair-measure']]);
        $this->order('carry', ['traits' => ['tight-stowage', 'keen-buyer']]);
        $this->trade($home, $good ?? self::fail(), 2, 'buy');
        $stay = 'You have done business here. Put a trait aside in another port, before you trade there.';
        $this->order('carry', ['traits' => ['tight-stowage', 'fair-measure']], $stay);
        $this->order('carry', ['traits' => ['tight-stowage']], $stay);
        $this->dock($home);
        $this->order('carry', ['traits' => ['tight-stowage', 'fair-measure']], $stay);
        $this->order('carry', ['traits' => ['tight-stowage', 'keen-buyer', 'wind-reader']]);
        $this->dock($there);
        $this->order('carry', ['traits' => ['tight-stowage', 'fair-measure', 'wind-reader']]);
        $this->trade($there, $good, 1, 'sell');
        $this->order('carry', ['traits' => ['tight-stowage', 'keen-buyer', 'wind-reader']], $stay);
    }

    public function testTheAuditWantsOnePaymentForEachCommissionAndNoneForTheRest(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('rope-samples');
        $this->dock($paper['home']);
        $this->hold($captain, new TaskState(1, [...$paper, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => 0]));
        $this->order('finish');
        $this->order('carry');
        $this->audit();
        $complaints = static fn (): array => array_filter(static::getContainer()->get(LedgerAudit::class)->checkAll(), static fn (string $p): bool => str_contains($p, 'too many or too few payments'));
        $line = $this->db()->fetchAssociative("SELECT * FROM ledger_entry WHERE counterparty LIKE 'patron:%'") ?: self::fail();
        unset($line['id']);
        $this->db()->insert('ledger_entry', $line);
        self::assertCount(1, $complaints(), 'Paid twice by one receipt.');
        $this->db()->executeStatement("DELETE FROM ledger_entry WHERE counterparty LIKE 'patron:%'");
        self::assertCount(1, $complaints(), 'Never paid.');
        $this->db()->insert('ledger_entry', $line);
        self::assertCount(0, $complaints());
        $this->db()->executeStatement("UPDATE ledger_entry SET receipt_id = (SELECT MAX(id) FROM action_receipt) WHERE counterparty LIKE 'patron:%'");
        self::assertCount(2, $complaints(), 'Paid for a change of traits.');
    }

    public function testAFullHoldStandsInNobodysWay(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('rope-samples');
        $this->dock($paper['home']);
        $this->db()->executeStatement("REPLACE INTO captain_cargo (captain_id, store, commodity_id, units) VALUES (?, 'hold', 'salt', 2400)", [$captain]);
        $this->order('take', ['offer' => $paper['key']]);
        $this->dock($paper['there']);
        $this->order('choose', ['end' => 1]);
        $this->order('finish');
        self::assertResponseIsSuccessful();
    }

    public function testTraitsAreEarnedCarriedAndFelt(): void
    {
        $captain = $this->sailor();
        $this->dock(self::VENICE);
        $no = 'Those traits cannot be carried together.';
        $this->order('carry', ['traits' => ['tight-stowage']], $no);
        $this->experience($captain, ['trader' => 24, 'explorer' => 24]);
        $this->order('carry', ['traits' => ['tight-stowage', 'penfriends']], $no);
        $this->order('carry', ['traits' => ['tight-stowage', 'tight-stowage']], $no);
        $this->order('carry', ['traits' => ['atlantis']], $no);
        $answer = $this->order('carry', ['traits' => ['tight-stowage', 'keen-buyer', 'wind-reader']]);
        self::assertSame(['tight-stowage', 'keen-buyer', 'wind-reader'], $answer['calling']['record']['traits']);
        $this->client->request('GET', '/api/v1/markets/'.self::VENICE);
        self::assertSame(-2000, $this->json()['board']['berthKg']);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertSame(1 << 13, $this->json()['sea']['hands']);
        $this->order('carry');
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertSame(0, $this->json()['sea']['hands'] ?? 0);
        $this->db()->executeStatement('UPDATE movement_actor SET town_walk = NULL');
        $this->postJson(self::API, ['commandId' => 'calling-at-sea-0001', 'epoch' => 1, 'action' => 'carry', 'traits' => ['tight-stowage']]);
        self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode(), 'Traits change on a quay.');
        $this->audit();
    }

    public function testOtherCaptainsSeeTheCalling(): void
    {
        $captain = $this->sailor();
        $actor = (int) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE captain_id = ?', [$captain]);
        $paper = self::paper('coast-drawing');
        $this->experience($captain, ['explorer' => 7]);
        $this->dock($paper['home']);
        $this->hold($captain, new TaskState(1, [...$paper, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => 0]));
        $this->order('finish');
        self::assertSame('2.2', $this->json()['calling']['record']['badge']);
        $this->client->loginUser($this->user('Lookout'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->db()->executeStatement('UPDATE movement_actor a JOIN movement_actor b ON b.id = ? SET a.plan = b.plan', [$actor]);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertSame('2.2', array_column($this->json()['roster'], null, 'actorId')[$actor]['calling'] ?? null);
    }

    /** docs/commissions.md#what-an-action-costs gives these figures. COST=1 prints them. */
    public function testACommissionInHandAddsNoQueryToAPollOrASale(): void
    {
        $captain = $this->sailor();
        $paper = self::paper('first-cargo');
        $good = $paper['good'] ?? self::fail();
        // One kernel for the whole test, so that its log of queries is the one read here.
        $this->client->disableReboot();
        $costs = [];
        $cost = function (string $what, callable $act) use (&$costs): void {
            /** @var DebugDataHolder $holder */
            $holder = static::getContainer()->get('doctrine.debug_data_holder');
            $holder->reset();
            $act();
            $costs[$what] = [\count($holder->getData()['default'] ?? []), \strlen((string) $this->client->getResponse()->getContent())];
        };
        $poll = fn () => $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '']);
        $look = fn () => $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'look' => true]);
        $this->dock($paper['home']);
        $this->trade($paper['home'], $good, 12, 'buy');
        foreach (['without', 'with'] as $case) {
            $this->dock($paper['home']);
            $poll();
            $look();
            $cost('poll '.$case, $poll);
            $cost('look '.$case, $look);
            $this->dock($paper['there']);
            $this->trade($paper['there'], $good, 1, 'sell');
            $cost('dock again '.$case, fn () => $this->postJson('/api/v1/movement/dock/'.$paper['there'], ['epoch' => 1]));
            $cost('sale '.$case, fn () => $this->trade($paper['there'], $good, 1, 'sell'));
            if ('without' === $case) {
                $this->dock($paper['home']);
                $cost('read', fn () => $this->client->request('GET', self::API));
                $cost('board', fn () => $this->client->request('GET', self::API.'?port='.$paper['home']));
                $cost('take', fn () => $this->order('take', ['offer' => $paper['key']]));
            }
        }
        $this->hold($captain, new TaskState(90, [...$paper, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => null]));
        $cost('choose', fn () => $this->order('choose', ['end' => 0]));
        $cost('finish', fn () => $this->order('finish'));
        if (false !== getenv('COST')) {
            fwrite(\STDERR, json_encode($costs, \JSON_THROW_ON_ERROR)."\n");
        }
        self::assertGreaterThan(0, $costs['poll with'][0]);
        foreach (['poll', 'look', 'dock again'] as $what) {
            self::assertSame($costs[$what.' without'][0], $costs[$what.' with'][0], $what);
        }
        self::assertLessThanOrEqual($costs['sale without'][0] + 1, $costs['sale with'][0]);
    }

    public function testNonsenseIsRefusedAndACallingBelongsToOneCaptain(): void
    {
        $captain = $this->sailor();
        $this->dock(self::VENICE);
        $order = ['commandId' => 'calling-nonsense-01', 'epoch' => 1, 'action' => 'take', 'offer' => 'x'];
        foreach ([
            ['action' => 'win'], ['action' => null], ['offer' => ['x']], ['offer' => str_repeat('x', 81)], ['end' => 2], ['end' => '0'], ['traits' => 'x'],
            ['traits' => [1]], ['traits' => ['a' => 'far-sight']], ['traits' => array_fill(0, 9, 'x')], ['epoch' => 0], ['commandId' => 'short'], ['leg' => 2], ['total' => 5],
        ] as $edit) {
            $this->postJson(self::API, [...$order, ...$edit]);
            self::assertResponseStatusCodeSame(422, json_encode($edit, \JSON_THROW_ON_ERROR));
        }
        $this->order('take', ['offer' => self::VENICE.'/1/hop'], 'That paper is no longer on the board.');
        $this->postJson(self::API, ['epoch' => 2] + $order);
        self::assertResponseStatusCodeSame(409);
        $this->client->request('GET', self::API.'?port=atlantis');
        self::assertSame([], $this->json()['calling']['board']);

        $this->client->loginUser($this->user('Bianca'));
        $this->client->request('GET', self::API);
        self::assertNull($this->json()['calling']);
        $this->client->request('GET', self::API, server: ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captain]);
        self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode());
        $this->client->restart();
        $this->postJson('/api/v1/auth/guest', []);
        $this->client->request('GET', self::API);
        self::assertResponseStatusCodeSame(401, 'A guest keeps commissions on the page.');
    }

    public function testEachTabOrdersForTheCaptainItSails(): void
    {
        $user = $this->user('Fleet');
        $roster = static::getContainer()->get(CaptainRoster::class);
        $lead = $roster->commission($user, 'Lead ship', self::VENICE);
        $this->depositFixture($user, $lead);
        $second = $roster->commission($user, 'Second ship', self::VENICE);
        $this->client->loginUser($user);
        $paper = static::getContainer()->get(Boards::class)->at(self::VENICE, (int) static::getContainer()->get('clock')->now()->format('Uv'))[0];
        $send = function (int $captain, string $action) use ($paper): void {
            $this->postJson(self::API, ['commandId' => 'calling-'.$action.'-order', 'epoch' => 1, 'action' => $action, 'offer' => $paper['key']], ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captain]);
            self::assertResponseIsSuccessful((string) $this->client->getResponse()->getContent());
        };
        // Both take the same paper under the same epoch: only the header tells the captains apart.
        foreach ([$lead, $second] as $captain) {
            $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captain];
            $this->postJson('/api/v1/movement/join', self::JOIN, $pin);
            $this->dock(self::VENICE, pin: $pin);
            $send($captain, 'take');
        }
        $send($lead, 'drop');
        foreach ([[$lead, null], [$second, $paper['key']]] as [$captain, $held]) {
            $this->client->request('GET', self::API, server: ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captain]);
            self::assertSame($held, $this->json()['calling']['task']['now']['key'] ?? null);
        }
        $this->client->request('GET', self::API);
        self::assertSame($paper['key'], $this->json()['calling']['task']['now']['key'], 'Without the header it is the default captain.');
    }

    #[SkipDatabaseRollback]
    public function testTwoTabsAtOnceArePaidOnce(): void
    {
        $captain = $this->sailor();
        try {
            $paper = self::paper('rope-samples');
            $this->dock($paper['home']);
            $this->hold($captain, new TaskState(1, [...$paper, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => 0]));
            $user = (string) $this->db()->fetchOne('SELECT user_id FROM captain WHERE id = ?', [$captain]);
            $answers = ParallelWorkers::run('calling-worker.php', array_map(static fn (int $tab): array => [$user, (string) $captain, self::NOON, 'calling-parallel-000'.$tab, $paper['key']], range(1, 3)));
            sort($answers);
            self::assertSame(['calling_refused', 'calling_refused'], \array_slice($answers, 0, 2));
            self::assertSame('paid '.($this->purse($captain) - 30000), $answers[2]);
            $this->audit();
        } finally {
            $this->db()->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
    }

    #[SkipDatabaseRollback]
    public function testTheMigrationGoesDownAndUpAndNobodyLosesAnything(): void
    {
        $db = $this->db();
        $run = static function (string $way) use ($db): void {
            $migration = new Version20261224100000($db, new NullLogger());
            $migration->$way(new Schema());
            foreach ($migration->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
        };
        $captain = $this->sailor();
        try {
            $before = $db->fetchAssociative('SELECT purse_minor, company FROM captain WHERE id = ?', [$captain]);
            $run('down');
            self::assertArrayNotHasKey('calling', $db->createSchemaManager()->listTableColumns('captain'));
            $run('up');
            self::assertSame($before, $db->fetchAssociative('SELECT purse_minor, company FROM captain WHERE id = ?', [$captain]));
            $this->client->request('GET', self::API);
            self::assertSame(0, $this->json()['calling']['record']['rev'], 'A captain from before starts at once.');

            // Why the migration asks for a wait of twelve hours: a finished paper is forgotten while it still hangs.
            $paper = self::paper('rope-samples');
            $this->dock($paper['home']);
            $done = [...$paper, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => 0];
            $this->hold($captain, new TaskState(1, $done));
            $this->order('finish');
            $gone = 'That paper is no longer on the board.';
            $this->order('take', ['offer' => $paper['key']], $gone);
            $run('down');
            $run('up');
            $this->order('take', ['offer' => $paper['key']]);
            $this->hold($captain, new TaskState(9, $done));
            $this->order('finish');
            self::assertNotSame([], array_filter(static::getContainer()->get(LedgerAudit::class)->checkAll(), static fn (string $p): bool => str_contains($p, 'was paid for a commission twice')));
            $run('down');
            $run('up');
            // Twelve hours later every board has new papers.
            $next = array_column(static::getContainer()->get(Boards::class)->at($paper['home'], $paper['until']), 'key');
            self::assertNotContains($paper['key'], $next);
            self::assertLessThanOrEqual(12 * 3_600_000, $paper['until'] - (int) static::getContainer()->get('clock')->now()->format('Uv'));
        } finally {
            if (!isset($db->createSchemaManager()->listTableColumns('captain')['calling'])) {
                $run('up');
            }
            $db->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
    }
}
