<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Entity\User;
use App\Movement\Actor;
use App\Movement\Intent;
use App\Movement\MovementData;
use App\Movement\MovementService;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\Pose;
use App\World\WorldMap;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/**
 * Several captains per account (docs/captains.md): commissioning from a home port, the global
 * and per-account limits, the default captain, one captain per game tab (several at once), and
 * ships that keep their positions and voyages while the account sails another captain.
 */
final class CaptainsTest extends WebCase
{
    use ClockSensitiveTrait;

    private const T0 = 1797163200000;
    private const VENICE = 'gn-3164603';
    private const NAPLES = 'gn-3172394';

    /** Open water, 30 km or more from any coast (VoyageTest::IONIAN). */
    private const IONIAN = [219300.0, -55660.0];

    /** About 242.9 km south-east of IONIAN: a passage just under 3 h under full sail (VoyageTest::THREE_HOURS). */
    private const THREE_HOURS = ['x' => 369646.0, 'z' => -246343.0];

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testAnAccountWithoutCaptainsIsAskedToCommissionOne(): void
    {
        $this->client->request('GET', '/account/captains');
        self::assertResponseRedirects();

        $this->client->loginUser($this->user('Anne Bonny'));
        $this->client->request('GET', '/account/captains');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('#new-h', 'Commission your first captain');
        self::assertSelectorExists('select[name="homePort"] option[value="'.self::VENICE.'"]');
        self::assertSelectorExists('select[name="figure"] option[value="female"]');
        self::assertSelectorNotExists('#captains-map');
        self::assertSelectorTextContains('main', 'You have 0 of 6 captains');

        $this->client->request('GET', '/api/v1/captains');
        self::assertResponseIsSuccessful();
        self::assertSame(['activeCaptainId' => null, 'limit' => 6, 'captains' => [], 'links' => ['captains' => '/account/captains']], $this->json());
    }

    public function testANewCaptainStartsAtItsHomePortWhileTheFirstKeepsSailingItsVoyage(): void
    {
        $user = $this->user('Anne Bonny');
        $first = $this->seedAtSea($user, ...self::IONIAN);
        $epoch = $this->join($user)['epoch'];
        $this->postJson('/api/v1/movement/voyage', ['epoch' => $epoch, 'commandId' => 'voyage-command-00001', 'waypoints' => [self::THREE_HOURS], 'sails' => 'full']);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/movement/leave', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();

        $this->commission($user, 'Calico Jack', self::VENICE);
        self::assertResponseRedirects('/account/captains');
        $second = $this->activeId($user);
        self::assertNotSame($first, $second);
        self::assertSame('Calico Jack', $this->db()->fetchOne('SELECT name FROM captain WHERE id = ?', [$second]));

        // The new captain's first join starts at Venice's harbour approach, bow to the quay: the chart spawn.
        $plan = self::arr($this->join($user)['plan']);
        $start = self::arr($plan['start']);
        $venice = $this->settlement(self::VENICE);
        $expected = MovementService::harbourSpawn($venice['harbour'], $venice['quay']);
        self::assertEqualsWithDelta($expected->x, $start['x'], 0.01);
        self::assertEqualsWithDelta($expected->z, $start['z'], 0.01);
        self::assertEqualsWithDelta($expected->h, $start['h'], 1e-5);
        /** @var MovementData $data */
        $data = static::getContainer()->get(MovementData::class);
        $spawn = $data->spawn();
        self::assertEqualsWithDelta($spawn->x, $start['x'], 0.01);
        self::assertEqualsWithDelta($spawn->z, $start['z'], 0.01);
        self::assertEqualsWithDelta($spawn->h, $start['h'], 1e-5);
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE user_id = ?', [$user->getId()]), 'Each captain has their own ship.');

        // An hour later the first captain is still on their voyage, about a third of the way.
        $this->clock->sleep(3600);
        $crawler = $this->client->request('GET', '/account/captains');
        self::assertResponseIsSuccessful();
        $ships = json_decode((string) $crawler->filter('#captains-map')->attr('data-ships'), true, 8, \JSON_THROW_ON_ERROR);
        self::assertIsArray($ships);
        $byId = array_column($ships, null, 'id');
        $away = self::arr($byId[$first] ?? null);
        self::assertSame('/account/captains/'.$first, $away['details']);
        self::assertSame('/account/captains/'.$second, self::arr($byId[$second] ?? null)['details']);
        $sailed = hypot((float) $away['x'] - self::IONIAN[0], (float) $away['z'] - self::IONIAN[1]);
        self::assertGreaterThan(60000, $sailed, 'The voyage sails on while the account sails another captain.');
        self::assertLessThan(100000, $sailed);
        self::assertStringStartsWith('On a voyage', (string) $away['where']);
        self::assertTrue(self::arr($byId[$second] ?? null)['active']);
        self::assertStringContainsString('Venice', (string) self::arr($byId[$second] ?? null)['where']);
        self::assertSelectorTextContains('.captain-card.active h3', 'Calico Jack');

        // Switching back resumes the first captain on the voyage, where the time away put them.
        $this->sail($user, $first, stay: true);
        self::assertResponseRedirects('/account/captains');
        self::assertSame($first, $this->activeId($user));
        $join = $this->join($user);
        self::assertSame('sailing', self::arr($join['voyage'])['status']);
        $resumed = self::arr(self::arr($join['plan'])['start']);
        self::assertEqualsWithDelta((float) $away['x'], (float) $resumed['x'], 2000);
        self::assertEqualsWithDelta((float) $away['z'], (float) $resumed['z'], 2000);
        self::assertContains('account.captain_switched', $this->auditTypes());
        self::assertContains('account.captain_commissioned', $this->auditTypes());
    }

    public function testATabThatNamesNoCaptainStopsInsteadOfTakingTheNewDefault(): void
    {
        $user = $this->user('Anne Bonny');
        $this->seedAtSea($user, ...self::IONIAN);
        $join = $this->join($user, 'tab-a-000001');
        $this->commission($user, 'Calico Jack', self::NAPLES);
        self::assertResponseRedirects('/account/captains');

        $this->postJson('/api/v1/movement/sync', ['epoch' => $join['epoch']]);
        self::assertSame('not_joined', $this->errorCode());
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant', 'joinId' => 'tab-a-000001', 'resumeEpoch' => $join['epoch']]);
        self::assertSame('superseded', $this->errorCode(), 'An automatic re-join never starts the new captain\'s ship.');
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE user_id = ?', [$user->getId()]));

        // A fresh start of the game (no resumeEpoch) sails the new captain.
        $this->join($user, 'tab-a-000002');
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE user_id = ?', [$user->getId()]));
    }

    public function testTheGlobalLimitAndAnAccountsOwnLimitAreEnforced(): void
    {
        $user = $this->user('Anne Bonny');
        $admin = $this->user('Harbour Master', admin: true);
        $this->client->loginUser($admin);
        $crawler = $this->client->request('GET', '/admin/settings');
        $this->client->submit($crawler->selectButton('Save captain limit')->form(['captain_limit' => '3']));
        self::assertResponseRedirects('/admin/settings');
        foreach (['First Mate', 'Second Mate', 'Third Mate'] as $name) {
            $this->commission($user, $name, self::VENICE);
            self::assertResponseRedirects('/account/captains');
        }
        $this->commission($user, 'Fourth Mate', self::VENICE);
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorTextContains('.notice.error', 'already has its 3 captains');
        self::assertSame(3, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$user->getId()]));

        $this->client->loginUser($admin);
        $crawler = $this->client->request('GET', '/admin/settings');
        $this->client->submit($crawler->selectButton('Save captain limit')->form(['captain_limit' => '4']));
        self::assertResponseRedirects('/admin/settings');
        $this->commission($user, 'Fourth Mate', self::VENICE);
        self::assertResponseRedirects('/account/captains');

        $this->client->loginUser($admin);
        $crawler = $this->client->request('GET', '/admin/users/'.$user->getId());
        self::assertSelectorTextContains('#captains-h + p', '4 of 4 captains');
        $this->client->submit($crawler->selectButton('Save captain limit')->form(['captain_limit' => '1']));
        self::assertResponseRedirects('/admin/users/'.$user->getId());
        $this->client->request('GET', '/admin/users/'.$user->getId());
        self::assertSelectorTextContains('#captains-h + p', '4 of 1 captain');
        self::assertSelectorTextContains('#captains-h + p', 'own limit; the global limit is 4');
        self::assertSelectorTextContains('section[aria-labelledby="captains-h"] table', 'Fourth Mate');

        $this->commission($user, 'Fifth Mate', self::VENICE);
        self::assertResponseStatusCodeSame(422);
        $this->client->request('GET', '/account/captains');
        self::assertSelectorTextContains('#new-h + p', 'reached your limit of 1 captain');
        self::assertSelectorTextNotContains('main', 'Next captain');

        // An empty value returns the account to the global limit.
        $this->client->loginUser($admin);
        $crawler = $this->client->request('GET', '/admin/users/'.$user->getId());
        $this->client->submit($crawler->selectButton('Save captain limit')->form(['captain_limit' => '']));
        $this->client->request('GET', '/admin/users/'.$user->getId());
        self::assertSelectorTextContains('#captains-h + p', '4 of 4 captains (global limit)');
        self::assertContains('settings.captain_limit', $this->auditTypes());
        self::assertContains('admin.captain_limit', $this->auditTypes());
    }

    public function testNamesAndHomePortsAreChecked(): void
    {
        $this->user('Mary Read');
        $user = $this->user('Anne Bonny');
        $other = $this->user('Jack Rackham');
        foreach ([
            ['Mary Read', self::VENICE, 'Another captain already sails under that name.'],
            ['x', self::VENICE, 'Use 3 to 24 letters'],
            ['<b>Bold</b>', self::VENICE, 'Use 3 to 24 letters'],
            ['Grace Malley', 'gn-1', 'Choose one of the listed home ports.'],
            ['Grace Malley', 'gn-3185728', 'Choose one of the listed home ports.'],
        ] as [$name, $port, $message]) {
            $this->commission($user, $name, $port);
            self::assertResponseStatusCodeSame(422);
            self::assertSelectorTextContains('.field-error', $message);
        }
        $this->commission($user, '  Grace   Malley ', self::VENICE);
        self::assertResponseRedirects('/account/captains');
        self::assertSame('Grace Malley', $this->db()->fetchOne('SELECT name FROM captain WHERE user_id = ?', [$user->getId()]));
        $this->commission($other, 'Grace Malley', self::VENICE);
        self::assertSelectorTextContains('.field-error', 'Another captain already sails under that name.');

        // A new account cannot take a captain's name either.
        $this->client->request('GET', '/logout');
        $crawler = $this->client->request('GET', '/register');
        $this->client->submit($crawler->selectButton('Create account')->form(['email' => 'grace@example.test', 'displayName' => 'Grace Malley', 'password' => 'a long enough password']));
        self::assertResponseStatusCodeSame(422);
    }

    public function testNoAccountCanSailAnotherAccountsCaptain(): void
    {
        $owner = $this->user('Anne Bonny');
        $this->commission($owner, 'Calico Jack', self::VENICE);
        $captain = $this->activeId($owner);
        $thief = $this->user('Jack Rackham');
        $this->commission($thief, 'Mister Gibbs', self::VENICE);
        $mine = $this->activeId($thief);

        $this->sail($thief, $captain);
        self::assertResponseStatusCodeSame(404);
        self::assertSame($mine, $this->activeId($thief));

        $crawler = $this->client->request('GET', '/account/captains');
        $this->client->request('POST', '/account/captains/'.$mine.'/sail', ['_token' => 'wrong']);
        self::assertResponseStatusCodeSame(403);
        self::assertCount(1, $crawler->filter('.captain-card'));

        $this->client->request('GET', '/api/v1/captains');
        self::assertSame([['id' => $mine, 'name' => 'Mister Gibbs', 'active' => true]], $this->json()['captains']);
    }

    public function testRostersShowTheCaptainsOwnName(): void
    {
        $watcher = $this->user('Anne Bonny');
        $this->commission($watcher, 'Calico Jack', self::VENICE);
        $sailor = $this->user('Jack Rackham');
        $this->commission($sailor, 'Mister Gibbs', self::VENICE);
        $this->join($sailor);
        $epoch = $this->join($watcher)['epoch'];
        $this->postJson('/api/v1/movement/sync', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();
        $sync = $this->json();
        $names = array_map(static fn (mixed $e): mixed => self::arr($e)['name'] ?? null, (array) ($sync['roster'] ?? []));
        self::assertContains('Mister Gibbs', $names);
        self::assertNotContains('Jack Rackham', $names);
    }

    public function testTwoTabsSailTwoCaptainsOfOneAccountAtOnce(): void
    {
        $user = $this->user('Anne Bonny');
        $this->commission($user, 'Calico Jack', self::VENICE);
        $this->commission($user, 'Mister Gibbs', self::VENICE);
        $ids = array_map('intval', $this->db()->fetchFirstColumn('SELECT id FROM captain WHERE user_id = ? ORDER BY id', [$user->getId()]));
        self::assertCount(2, $ids);
        [$jack, $gibbs] = $ids;
        $tabA = $this->pin($jack);
        $tabB = $this->pin($gibbs);

        $a = $this->join($user, 'tab-a-000001', $tabA);
        $b = $this->join($user, 'tab-b-000001', $tabB);
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE user_id = ? AND lease_until_ms > ?', [$user->getId(), (int) $this->clock->now()->format('Uv')]));

        // Each tab keeps its own ship, and each sees the other on the shared sea.
        $this->postJson('/api/v1/movement/sync', ['epoch' => $a['epoch']], $tabA);
        self::assertResponseIsSuccessful();
        self::assertContains('Mister Gibbs', $this->rosterNames());
        $this->postJson('/api/v1/movement/sync', ['epoch' => $b['epoch']], $tabB);
        self::assertResponseIsSuccessful();
        self::assertContains('Calico Jack', $this->rosterNames());

        // A trade from tab A pays from Calico Jack's purse only.
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => $this->quoteNow(self::VENICE, 'grain', 5), 'epoch' => $a['epoch'], 'commandId' => 'order-tab-a-grain-01'], $tabA);
        self::assertResponseIsSuccessful();
        $revisions = $this->db()->fetchAllKeyValue('SELECT id, revision FROM captain WHERE user_id = ?', [$user->getId()]);
        self::assertGreaterThan(0, (int) $revisions[$jack], 'The starting purse and the order are on Calico Jack.');
        self::assertSame(0, (int) $revisions[$gibbs]);
        $this->client->request('GET', '/api/v1/markets/'.self::VENICE, server: $tabB);
        self::assertSame([], self::arr(self::arr($this->json()['board'] ?? null)['hold'] ?? null), 'Tab B sees Mister Gibbs\'s empty hold.');
        $loads = $this->db()->fetchAllKeyValue('SELECT captain_id, load_permille FROM movement_actor WHERE user_id = ?', [$user->getId()]);
        self::assertGreaterThan(0, (int) $loads[$jack]);
        self::assertSame(0, (int) $loads[$gibbs], 'Only the trading captain\'s ship rides lower.');

        // The admin world view lists both ships.
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/world/ships.json');
        self::assertResponseIsSuccessful();
        $mine = array_values(array_filter((array) $this->json()['ships'], static fn (mixed $s): bool => \is_array($s) && ($s['userId'] ?? null) === $user->getId()));
        $names = array_map(static fn (mixed $s): mixed => self::arr($s)['name'] ?? null, $mine);
        sort($names);
        self::assertSame(['Calico Jack', 'Mister Gibbs'], $names);
    }

    public function testInvalidFigureCannotCommissionACaptain(): void
    {
        $this->client->loginUser($this->user('Adriana Costa'));
        $form = $this->client->request('GET', '/account/captains')->selectButton('Commission captain')->form();
        $form->disableValidation();
        $this->client->submit($form, ['name' => 'Maria Costa', 'homePort' => self::VENICE, 'figure' => 'unknown']);
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorExists('#figure-error');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain'));
    }

    public function testTheWardrobeFollowsTheTabBeforeAndAfterTheFirstTrade(): void
    {
        $user = $this->user('Adriana Costa');
        $this->client->loginUser($user);
        $form = $this->client->request('GET', '/account/captains')->selectButton('Commission captain')->form();
        $this->client->submit($form, ['name' => 'Maria Costa', 'homePort' => self::VENICE, 'figure' => 'female']);
        self::assertResponseRedirects('/account/captains');
        $tab = $this->pin($this->activeId($user));
        $this->commission($user, 'Benito Costa', self::VENICE);
        $this->client->request('GET', '/api/v1/captain/look', server: $tab);
        self::assertResponseIsSuccessful();
        self::assertTrue($this->client->getResponse()->headers->hasCacheControlDirective('no-store'));
        $look = self::arr($this->json()['look']);
        self::assertTrue($look['female']);
        self::assertFalse($look['beard']);
        $look['coat'] = 'Bordeaux';
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => $look], $tab);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', '/api/v1/captain/look', server: $tab);
        self::assertSame($look, $this->json()['look']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT SUM(revision) FROM captain'));
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM action_receipt'));

        $join = $this->join($user, 'tab-outfit-001', $tab);
        $total = $this->quoteNow(self::VENICE, 'grain', 5);
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => $total, 'epoch' => $join['epoch'], 'commandId' => 'order-tab-outfit-01'], $tab);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', '/api/v1/captain/look', server: $tab);
        self::assertSame($look, $this->json()['look']);
        $look['hair'] = 'Silver';
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => $look], $tab);
        self::assertResponseIsSuccessful();
        $saved = self::arr($this->json()['captain']);
        self::assertSame('Maria Costa', $saved['name']);
        self::assertSame($look, $saved['look']);
        self::assertSame(30000 - $total, $saved['purseMinor']);
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => $look], $tab);
        self::assertSame($saved, $this->json()['captain']);
        // A tab opened before wardrobe v2 can still change dye without changing figure.
        unset($look['female']);
        $look['hair'] = 'Ink';
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => $look], $tab);
        self::assertResponseIsSuccessful();
        self::assertSame([...$look, 'female' => true], self::arr($this->json()['captain'])['look']);

        $this->client->request('GET', '/api/v1/captain/look');
        self::assertFalse(self::arr($this->json()['look'])['female']);
        self::assertSame('Admiralty', self::arr($this->json()['look'])['coat']);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'create'"));
    }

    public function testATabCanOnlyNameACaptainOfItsOwnAccount(): void
    {
        $other = $this->user('Jack Rackham');
        $this->commission($other, 'Mister Gibbs', self::VENICE);
        $theirs = (int) $this->db()->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$other->getId()]);
        $user = $this->user('Anne Bonny');
        $this->commission($user, 'Calico Jack', self::VENICE);

        foreach ([(string) $theirs, '0', 'abc', '12345678901', '-1'] as $header) {
            $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'], ['HTTP_X_MAESTRALE_CAPTAIN' => $header]);
            self::assertResponseStatusCodeSame(409, $header);
            self::assertSame('captain_unknown', $this->errorCode());
            $this->client->request('GET', '/api/v1/markets/'.self::VENICE, server: ['HTTP_X_MAESTRALE_CAPTAIN' => $header]);
            self::assertResponseStatusCodeSame(409, $header);
            $this->client->request('GET', '/api/v1/captain/look', server: ['HTTP_X_MAESTRALE_CAPTAIN' => $header]);
            self::assertResponseStatusCodeSame(409, $header);
            self::assertSame('captain_unknown', $this->errorCode());
            $this->sendJson('PUT', '/api/v1/captain/look', ['look' => []], ['HTTP_X_MAESTRALE_CAPTAIN' => $header]);
            self::assertResponseStatusCodeSame(409, $header);
            self::assertSame('captain_unknown', $this->errorCode());
        }
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor'));
    }

    public function testEveryHomePortStartsInOpenWater(): void
    {
        self::bootKernel();
        $container = static::getContainer();
        /** @var CaptainRoster $roster */
        $roster = $container->get(CaptainRoster::class);
        /** @var MovementData $data */
        $data = $container->get(MovementData::class);
        $coast = $data->coastGuard();
        $ports = $roster->homePorts();
        self::assertGreaterThanOrEqual(20, \count($ports));
        foreach ($ports as $port) {
            $s = $this->settlement($port['id']);
            $pose = MovementService::harbourSpawn($s['harbour'], $s['quay']);
            self::assertNull($coast->check($pose->x, $pose->z), $port['name'].' starts on land or off the chart.');
            self::assertLessThan(475, hypot($pose->x - $s['quay']['x'], $pose->z - $s['quay']['z']), $port['name'].' starts within reach of its quay market.');
        }
    }

    private function commission(User $user, string $name, string $port): void
    {
        $this->fundBank($user);
        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', '/account/captains');
        $token = $crawler->filter('input[name="_token"]')->attr('value');
        $this->client->request('POST', '/account/captains', ['name' => $name, 'homePort' => $port, '_token' => $token, 'expectedCost' => $crawler->filter('input[name="expectedCost"]')->count() ? $crawler->filter('input[name="expectedCost"]')->attr('value') : -1]);
    }

    private function sail(User $user, int $captainId, bool $stay = false): void
    {
        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', '/account/captains');
        $token = $crawler->filter('input[name="_token"]')->attr('value');
        $this->client->request('POST', '/account/captains/'.$captainId.'/sail', ['_token' => $token, 'then' => $stay ? 'stay' : '']);
    }

    /**
     * @param array<string, string> $tab
     *
     * @return array<string, mixed>
     */
    private function join(User $user, ?string $joinId = null, array $tab = []): array
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant', ...(null === $joinId ? [] : ['joinId' => $joinId])], $tab);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    /** @return array<string, string> the server parameters of a game tab sailing this captain */
    private function pin(int $captainId): array
    {
        return ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captainId];
    }

    /** @return list<mixed> */
    private function rosterNames(): array
    {
        return array_values(array_map(static fn (mixed $e): mixed => self::arr($e)['name'] ?? null, (array) ($this->json()['roster'] ?? [])));
    }

    private function activeId(User $user): int
    {
        return (int) $this->db()->fetchOne('SELECT active_captain_id FROM user_account WHERE id = ?', [$user->getId()]);
    }

    /** @return array{harbour: array{x: float, z: float}, quay: array{x: float, z: float}} */
    private function settlement(string $id): array
    {
        /** @var WorldMap $world */
        $world = static::getContainer()->get(WorldMap::class);
        $s = $world->settlement($id);
        self::assertNotNull($s);

        return $s;
    }

    /** The account's first captain, at rest at (x, z) with a dead lease. Returns its id. */
    private function seedAtSea(User $user, float $x, float $z): int
    {
        $userId = (int) $user->getId();
        /** @var CaptainRoster $roster */
        $roster = static::getContainer()->get(CaptainRoster::class);
        $captainId = $roster->ensureActive($userId);
        /** @var MovementStore $store */
        $store = static::getContainer()->get(MovementStore::class);
        $intent = Intent::hold(0);
        $store->withLockedRow(Actor::captain($userId, $captainId), static function (?array $row, int $id) use ($store, $userId, $x, $z, $intent): void {
            $plan = new Plan($id, 'sea:mediterranean', 1, 1, self::T0, new Pose($x, $z, 0, 0), [], self::T0, 'open', ['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze'], $intent);
            $store->save([
                'id' => $id, 'user_id' => $userId, 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null,
                'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0,
                'epoch' => 1, 'revision' => 1, 'intent_seq' => 0, 'intent' => $intent, 'plan' => $plan, 'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null,
                'plan_end_ms' => self::T0, 'lease_until_ms' => self::T0, 'lease_renewed_ms' => self::T0, 'updated_at_ms' => self::T0,
            ]);
        }, create: true);

        return $captainId;
    }

    /** @return array<string, mixed> */
    private static function arr(mixed $value): array
    {
        self::assertIsArray($value);

        /** @var array<string, mixed> */
        return $value;
    }
}
