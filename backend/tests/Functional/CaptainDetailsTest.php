<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Entity\User;
use App\Http\RateLimits;
use App\Market\MarketRules;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\DomCrawler\Crawler;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;

/**
 * The captain details dialog (docs/captains.md#captain-details): every detail of one of the
 * account's own captains, before and after the first trade, read without changing the default
 * captain, the ship or the economy, and never for another account's captain.
 */
final class CaptainDetailsTest extends WebCase
{
    use ClockSensitiveTrait;

    private const VENICE = 'gn-3164603';
    private const NAPLES = 'gn-3172394';
    private const XHR = ['HTTP_X_REQUESTED_WITH' => 'XMLHttpRequest'];

    protected function setUp(): void
    {
        parent::setUp();
        static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testTheDialogShowsAnOwnCaptainsShipCargoStorageStandingAndActivityAndChangesNothing(): void
    {
        $owner = $this->user('Grace OMalley');
        $this->client->loginUser($owner);
        $roster = static::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($owner, 'First Mate', self::VENICE);
        $this->fundBank($owner);
        $second = $roster->commission($owner, 'Second Mate', self::NAPLES, 'female');
        $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first];
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'], $pin);
        self::assertResponseIsSuccessful();
        $total = $this->quoteNow(self::VENICE, 'grain', 5);
        $order = ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => $total, 'epoch' => 1, 'commandId' => 'details-grain-buy-01'];
        // Storing two sacks moves their share of the cost; the dialog shows the rounded average of each stack.
        $stored = intdiv($total * 2, 5);
        $this->postJson('/api/v1/markets/'.self::VENICE, $order, $pin);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/markets/'.self::VENICE, [...array_diff_key($order, ['maxTotal' => 0]), 'units' => 2, 'side' => 'store', 'commandId' => 'details-grain-store-1'], $pin);
        self::assertResponseIsSuccessful();
        $db = $this->db();
        $db->executeStatement("INSERT INTO captain_cargo (captain_id, store, commodity_id, units) VALUES (?, 'hold', 'fresh-fish', 3)", [$first]);
        $db->executeStatement("INSERT INTO captain_ship_item (captain_id, item_id, price_paid_minor, acquired_at) VALUES (?, 'sweeps', 5500, '2026-12-13 12:30:00')", [$first]);
        $db->executeStatement(
            "INSERT INTO action_receipt (captain_id, command_id, command, request_hash, response, revision_after, created_at) VALUES (?, 'details-signal-0001', 'signal', ?, ?, 4, '2026-12-13 11:45:00')",
            [$first, random_bytes(32), json_encode(['action' => 'warn', 'change' => 10, 'sequence' => 1, 'reputation' => 10, 'paid' => 1, 'appliedAtMs' => 1797162300000, 'targetId' => 7], \JSON_THROW_ON_ERROR)],
        );
        $db->executeStatement(
            "INSERT INTO action_receipt (captain_id, command_id, command, request_hash, response, revision_after, created_at) VALUES (?, 'details-bank-000001', 'deposit', ?, ?, 5, '2026-12-13 11:46:00')",
            [$first, random_bytes(32), json_encode(['settlementId' => self::VENICE, 'amountMinor' => 500, 'feeMinor' => 0, 'balanceMinor' => 500, 'purseMinor' => 29500], \JSON_THROW_ON_ERROR)],
        );
        $db->executeStatement(
            "INSERT INTO action_receipt (captain_id, command_id, command, request_hash, response, revision_after, created_at) VALUES (?, 'details-note-000001', 'market_note', ?, ?, 6, '2026-12-13 11:47:00')",
            [$first, random_bytes(32), json_encode(['offerId' => 'abc', 'seller' => 2, 'buyer' => 1, 'priceMinor' => 100, 'entries' => 2], \JSON_THROW_ON_ERROR)],
        );
        $db->insert('fleet_standing', ['user_id' => $owner->getId(), 'reputation' => 10, 'paid' => 1, 'signal_sequence' => 1, 'applied_at_ms' => 1797162300000, 'recent' => '[]']);
        $before = $this->state($owner);

        $crawler = $this->client->request('GET', '/account/captains/'.$first, server: self::XHR);
        self::assertResponseIsSuccessful();
        $response = $this->client->getResponse();
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertContains('X-Requested-With', $response->getVary());
        self::assertStringNotContainsString('<html', (string) $response->getContent(), 'The dialog gets only its contents.');
        self::assertSame('First Mate', $crawler->filter('#captain-detail-title')->text());
        self::assertStringNotContainsString('Default captain', $crawler->filter('.captain-detail-head')->text(), 'Second Mate is the default captain.');

        $record = $this->section($crawler, 'cd-record-h');
        self::assertStringContainsString('Venice', $record);
        self::assertStringContainsString('13 December 2026', $record);
        self::assertStringContainsString(static::getContainer()->get(\App\Captain\CaptainCatalog::class)->economy()->currency->format(static::getContainer()->get(MarketRules::class)->grant() - $total), $record);
        self::assertStringNotContainsString('paid at the first trade', $record);

        $look = $this->section($crawler, 'cd-look-h');
        self::assertMatchesRegularExpression('/Figure\s*Male/', $look);
        foreach (['Skin tone', 'Hair', 'Coat', 'Sash', 'Tricorne', 'Beard', 'Ponytail'] as $fact) {
            self::assertStringContainsString($fact, $look);
        }
        self::assertCount(4, $crawler->filter('svg.swatch circle[fill^="#"]'), 'Each dye shows the colour the game draws.');

        $standing = $this->section($crawler, 'cd-standing-h');
        self::assertStringContainsString('Neutral · Leaning Merchant', $standing);
        self::assertStringContainsString('Reputation +10', $standing);

        self::assertStringContainsString('Two-masted merchant brig', $this->section($crawler, 'cd-ship-h'));
        self::assertStringContainsString('120 000 kg', $this->section($crawler, 'cd-ship-h'));
        self::assertSame(['Two-masted merchant brig Hull Sailing', 'Long sweeps Outfit Fitted'], $this->rows($crawler, 'cd-ship-h', 3));

        $hold = $this->section($crawler, 'cd-hold-h');
        self::assertStringContainsString('225 of 120 000 kg used', $hold);
        self::assertSame(['Fresh fish 3 crates 75 0.00 silver · no purchase recorded', 'Grain 3 150 '.$this->silver(intdiv($total - $stored + 1, 3))], $this->rows($crawler, 'cd-hold-h'));
        self::assertStringContainsString('1 stack in storage', $this->section($crawler, 'cd-store-h'));
        self::assertSame(['Grain 2 100 '.$this->silver(intdiv($stored + 1, 2))], $this->rows($crawler, 'cd-store-h'));

        $log = $this->section($crawler, 'cd-log-h');
        self::assertStringContainsString('Exchanged market notes (2 ports)', $log);
        self::assertStringContainsString('Deposited to fleet bank at Venice', $log);
        self::assertStringContainsString('Signalled safe passage (+10 reputation)', $log);
        self::assertStringContainsString('Stored 2 grain in the entrepôt at Venice', $log);
        self::assertStringContainsString('Bought 5 grain at Venice', $log);
        self::assertStringContainsString('Captain commissioned', $log);
        self::assertStringContainsString('−'.$this->silver($total), $log);

        $other = $this->client->request('GET', '/account/captains/'.$second, server: self::XHR);
        self::assertStringContainsString('Reputation +10', $this->section($other, 'cd-standing-h'));
        self::assertStringNotContainsString('Signalled safe passage', $this->section($other, 'cd-log-h'));
        $this->client->request('GET', '/account/captains');
        self::assertSelectorTextContains('body', 'Fleet standing · Neutral · Leaning Merchant · Reputation +10');

        self::assertSame($before, $this->state($owner), 'Reading the details changes neither the default captain, the ships nor the economy.');
        self::assertSame($second, $roster->active((int) $owner->getId()));
    }

    public function testANewCaptainBeforeTheFirstTradeShowsTheStarterShipAndEmptyStoresAsAPage(): void
    {
        $owner = $this->user('Mary Wolverston');
        $this->client->loginUser($owner);
        $roster = static::getContainer()->get(CaptainRoster::class);
        $id = $roster->commission($owner, 'Lady Killigrew', self::NAPLES, 'female');
        $before = $this->state($owner);

        $crawler = $this->client->request('GET', '/account/captains/'.$id);
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('h1', 'Captain Lady Killigrew');
        self::assertSelectorExists('a[href="/account/captains"]');
        $head = $crawler->filter('.captain-detail-head')->text();
        self::assertStringContainsString('Default captain', $head);
        self::assertStringContainsString('Before first trade', $head);
        self::assertStringContainsString('Waiting at Naples', $head);
        self::assertStringContainsString('paid at the first trade', $this->section($crawler, 'cd-record-h'));
        self::assertMatchesRegularExpression('/Figure\s*Female/', $this->section($crawler, 'cd-look-h'));
        self::assertStringContainsString('Neutral', $this->section($crawler, 'cd-standing-h'));
        self::assertStringNotContainsString('Leaning', $this->section($crawler, 'cd-standing-h'));
        self::assertStringContainsString('Reputation 0', $this->section($crawler, 'cd-standing-h'));
        self::assertStringContainsString('Only the admiral receives a starting purse', $this->section($crawler, 'cd-ship-h'));
        self::assertStringContainsString('0 of 120 000 kg used', $this->section($crawler, 'cd-hold-h'));
        self::assertStringContainsString('The hold is empty.', $this->section($crawler, 'cd-hold-h'));
        self::assertStringContainsString('Nothing stored.', $this->section($crawler, 'cd-store-h'));
        self::assertStringContainsString('No receipts yet.', $this->section($crawler, 'cd-log-h'));

        self::assertSame($before, $this->state($owner), 'The details never pay the starting grant.');
    }

    public function testNoAccountSeesAnotherAccountsCaptain(): void
    {
        $roster = static::getContainer()->get(CaptainRoster::class);
        $theirs = $roster->commission($this->user('Jeanne de Clisson'), 'Lioness', self::VENICE);

        $this->client->request('GET', '/account/captains/'.$theirs);
        self::assertResponseRedirects();
        self::assertStringEndsWith('/login', (string) $this->client->getResponse()->headers->get('Location'));

        $intruder = $this->user('Ching Shih');
        $this->client->loginUser($intruder);
        $roster->commission($intruder, 'Red Flag', self::VENICE);
        foreach ([[], self::XHR] as $server) {
            $this->client->request('GET', '/account/captains/'.$theirs, server: $server);
            self::assertResponseStatusCodeSame(404);
            self::assertSelectorNotExists('article.captain-detail');
        }
        $this->client->request('GET', '/account/captains/999999', server: self::XHR);
        self::assertResponseStatusCodeSame(404);
    }

    public function testTheAccountAndCaptainsPagesLinkEachCaptainToItsDialog(): void
    {
        $owner = $this->user('Sayyida al Hurra');
        $this->client->loginUser($owner);
        $crawler = $this->client->request('GET', '/account');
        self::assertSelectorNotExists('#roll-h');

        $roster = static::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($owner, 'Tetouan', self::VENICE);
        $this->fundBank($owner);
        $second = $roster->commission($owner, 'Chefchaouen', self::NAPLES);

        $crawler = $this->client->request('GET', '/account');
        self::assertResponseIsSuccessful();
        self::assertSelectorExists('script[src*="ui/captain-details.js"]');
        self::assertSelectorExists('dialog#captain-dialog [data-dialog-body]');
        $links = $crawler->filter('.captain-roll a[data-captain-details]');
        self::assertSame(['/account/captains/'.$first, '/account/captains/'.$second], $links->each(static fn (Crawler $a): string => (string) $a->attr('href')));
        self::assertStringContainsString('Default', $links->eq(1)->text());
        self::assertStringNotContainsString('Default', $links->eq(0)->text());
        self::assertStringContainsString('Before first trade', $links->eq(0)->text());

        $crawler = $this->client->request('GET', '/account/captains');
        self::assertResponseIsSuccessful();
        self::assertSelectorExists('dialog#captain-dialog');
        foreach ([$first, $second] as $id) {
            $card = $crawler->filter('.captain-card[data-captain-id="'.$id.'"]');
            self::assertCount(2, $card->filter('a[data-captain-details][href="/account/captains/'.$id.'"]'), 'The name and the Details button open the dialog.');
        }
    }

    public function testTheDialogSaysWhenTheReadLimitIsReached(): void
    {
        $owner = $this->user('Rachel Wall');
        $this->client->loginUser($owner);
        $id = static::getContainer()->get(CaptainRoster::class)->commission($owner, 'Wall Street', self::VENICE);

        // The test cache is an in-memory array that the kernel empties before every request
        // after its first. Use up the limit in a fresh kernel, then send the one request.
        $this->client->disableReboot();
        $kernel = $this->client->getKernel();
        $kernel->shutdown();
        $kernel->boot();
        $limits = static::getContainer()->get(RateLimits::class);
        try {
            for ($i = 0; $i < 100; ++$i) {
                $limits->captainRead((int) $owner->getId());
            }
            self::fail('The captain read limit was never reached.');
        } catch (TooManyRequestsHttpException) {
        }

        $this->client->request('GET', '/account/captains/'.$id, server: self::XHR);
        self::assertResponseStatusCodeSame(429);
        self::assertTrue($this->client->getResponse()->headers->has('Retry-After'));
        self::assertSelectorTextContains('#captain-detail-title', 'Captain details');
        self::assertSelectorTextContains('.notice.error', 'Too many requests');
    }

    /** @return array<string, mixed> */
    private function state(User $owner): array
    {
        $db = $this->db();
        $userId = $owner->getId();

        return [
            'active' => $db->fetchOne('SELECT active_captain_id FROM user_account WHERE id = ?', [$userId]),
            'captains' => $db->fetchAllAssociative('SELECT * FROM captain WHERE user_id = ? ORDER BY id', [$userId]),
            'ships' => $db->fetchAllAssociative('SELECT * FROM movement_actor WHERE user_id = ? ORDER BY id', [$userId]),
            'voyages' => $db->fetchAllAssociative('SELECT v.* FROM movement_voyage v JOIN movement_actor m ON m.id = v.actor_id WHERE m.user_id = ? ORDER BY v.actor_id', [$userId]),
            'cargo' => $db->fetchAllAssociative('SELECT g.* FROM captain_cargo g JOIN captain c ON c.id = g.captain_id WHERE c.user_id = ? ORDER BY g.captain_id, g.store, g.commodity_id', [$userId]),
            'items' => $db->fetchAllAssociative('SELECT i.* FROM captain_ship_item i JOIN captain c ON c.id = i.captain_id WHERE c.user_id = ? ORDER BY i.captain_id, i.item_id', [$userId]),
            'receipts' => (int) $db->fetchOne('SELECT COUNT(*) FROM action_receipt r JOIN captain c ON c.id = r.captain_id WHERE c.user_id = ?', [$userId]),
            'ledger' => (int) $db->fetchOne('SELECT COUNT(*) FROM ledger_entry'),
        ];
    }

    private function section(Crawler $crawler, string $headingId): string
    {
        return $crawler->filter('section[aria-labelledby="'.$headingId.'"]')->text();
    }

    /** @return list<string> the first $cells cells of each body row */
    private function rows(Crawler $crawler, string $headingId, int $cells = 99): array
    {
        return $crawler->filter('section[aria-labelledby="'.$headingId.'"] tbody tr')->each(
            static fn (Crawler $row): string => implode(' ', \array_slice($row->filter('td')->each(static fn (Crawler $td): string => $td->text()), 0, $cells)),
        );
    }
}
