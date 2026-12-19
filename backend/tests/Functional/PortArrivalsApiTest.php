<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Entity\User;
use App\Movement\Actor;
use App\Movement\Intent;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\PortArrivals;
use App\Movement\Pose;
use App\Movement\Shipping;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** GET /api/v1/arrivals (docs/api.md#expected-arrivals, docs/economy.md#expected-arrivals). */
final class PortArrivalsApiTest extends WebCase
{
    use ClockSensitiveTrait;

    /** 2026-12-13 12:00 UTC, on a 10-minute tick: shared/data/economy/arrivals-parity.json. */
    private const T0 = 1797163200000;
    private const VENICE = 'gn-3164603';
    /** Siderno's harbour approach, a straight run across open Ionian water from IONIAN. */
    private const SIDERNO = 'gn-2523113';
    private const IONIAN = [219300.0, -55660.0];

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testTheBoardCountsTradersDueInTheWindowOfTheCurrentTick(): void
    {
        $this->client->loginUser($this->user('Chart reader'));
        $this->client->request('GET', '/api/v1/arrivals');
        self::assertResponseIsSuccessful();
        $board = $this->json();
        self::assertSame(['serverTimeMs' => self::T0, 'fromMs' => self::T0, 'untilMs' => self::T0 + 3_600_000, 'nextMs' => self::T0 + 600_000, 'windowMs' => 3_600_000, 'levels' => ['quiet', 'busy', 'crowded']], array_diff_key($board, ['ports' => 1]));
        /** @var array<string, array<string, mixed>> $ports */
        $ports = $board['ports'];
        self::assertSame(['level' => 'crowded', 'npcTraders' => 22], $ports[self::VENICE]);
        self::assertSame(['level' => 'busy', 'npcTraders' => 9], $ports['gn-3176219']);
        self::assertSame(['busy' => 299, 'crowded' => 259, 'quiet' => 437], self::levelCounts($ports));
        foreach ($ports as $entry) {
            self::assertSame(['level', 'npcTraders'], array_keys($entry), 'Each port carries a level and an NPC count, nothing else.');
            self::assertGreaterThan(0, $entry['npcTraders']);
        }

        // Five minutes on: the same window until nextMs.
        $this->clock->sleep(300);
        $this->client->request('GET', '/api/v1/arrivals');
        self::assertSame(self::T0, $this->json()['fromMs']);
        self::assertSame(self::T0 + 300_000, $this->json()['serverTimeMs']);
        // The next tick slides the window.
        $this->clock->sleep(300);
        $this->client->request('GET', '/api/v1/arrivals');
        self::assertSame(self::T0 + 600_000, $this->json()['fromMs']);
    }

    public function testGuestsAndAnonymousVisitorsGetNoBoard(): void
    {
        $this->client->request('GET', '/api/v1/arrivals');
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        $this->client->request('GET', '/api/v1/arrivals');
        self::assertResponseStatusCodeSame(401, 'Guests count the built-in timetable in the browser, like their local market.');
    }

    public function testAnAdminAssignedTraderCounts(): void
    {
        $lanes = self::getContainer()->get(Shipping::class)->catalogue();
        $route = null;
        foreach ($lanes as $id => $lane) {
            if (self::VENICE === $lane['a']) {
                $route = $id;
                break;
            }
        }
        self::assertNotNull($route);
        $cycle = 2 * $lanes[$route]['trip'];
        // Home (a) is reached when t + phase + 25 s is a whole number of round trips: here at T0 + 60 s.
        $phase = ((-(self::T0 + 60_000 + 25_000)) % $cycle + $cycle) % $cycle;
        $this->db()->insert('merchant_assignment', ['npc_id' => 1_000_000, 'revision' => 1, 'original_route' => null, 'route_id' => $route, 'name' => 'Late Tide', 'hull_id' => 'hero-merchant', 'phase_ms' => $phase, 'since_ms' => 0, 'until_ms' => null, 'trades' => 1]);
        $this->db()->insert('merchant_assignment', ['npc_id' => 1_000_001, 'revision' => 1, 'original_route' => null, 'route_id' => $route, 'name' => 'Idle Gull', 'hull_id' => 'hero-merchant', 'phase_ms' => $phase, 'since_ms' => 0, 'until_ms' => null, 'trades' => 0]);

        $this->client->loginUser($this->user('Fleet watcher'));
        $this->client->request('GET', '/api/v1/arrivals');
        self::assertSame(['level' => 'crowded', 'npcTraders' => 23], $this->json()['ports'][self::VENICE], 'One more trader; a ship that does not trade is not counted.');
    }

    public function testTheBoardReadsClocksAndAssignmentsOncePerTick(): void
    {
        $arrivals = self::getContainer()->get(PortArrivals::class);
        $holder = $this->debugData();
        $holder->reset();
        $first = $arrivals->board(self::T0 + 1000);
        self::assertSame($first, $arrivals->board(self::T0 + 599_999));
        self::assertCount(2, $this->queries($holder, ''));
        self::assertCount(1, $this->queries($holder, 'npc_passage'));
        self::assertStringContainsString('merchant_assignment', $this->queries($holder)[0]);
        $arrivals->board(self::T0 + 600_000);
        self::assertCount(4, $this->queries($holder, ''));
    }

    public function testAPlayerVoyageToAPortChangesNothingAndNamesNoOne(): void
    {
        $reader = $this->user('Harbour gossip');
        $this->client->loginUser($reader);
        $this->client->request('GET', '/api/v1/arrivals');
        $before = (string) $this->client->getResponse()->getContent();

        // Another captain sets a voyage that ends at Siderno's harbour approach, then leaves.
        $sailor = $this->user('Secret Course');
        $this->seedAtSea($sailor, ...self::IONIAN);
        $this->client->loginUser($sailor);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $epoch = $this->json()['epoch'];
        $approach = $this->approach(self::SIDERNO);
        $this->postJson('/api/v1/movement/voyage', ['epoch' => $epoch, 'commandId' => 'arrivals-voyage-0001', 'waypoints' => [$approach], 'sails' => 'full']);
        self::assertResponseIsSuccessful();
        self::assertSame('sailing', $this->json()['voyage']['status']);
        $this->postJson('/api/v1/movement/leave', ['epoch' => $epoch]);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM movement_voyage WHERE status = 'sailing'"));

        $actorId = (string) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE user_id = ?', [$sailor->getId()]);

        $this->client->loginUser($reader);
        $this->client->request('GET', '/api/v1/arrivals');
        // The kernel of the request just made, with the queries it ran.
        $queries = $this->queries($this->debugData(), '');
        $after = (string) $this->client->getResponse()->getContent();
        self::assertSame($before, $after, 'A player heading to a port moves neither its count nor its level.');
        foreach (['Secret Course', $actorId, 'voyage', 'waypoint', 'captain'] as $secret) {
            self::assertStringNotContainsStringIgnoringCase('"'.$secret.'"', $after);
        }
        self::assertNotEmpty($queries);
        foreach ($queries as $sql) {
            self::assertDoesNotMatchRegularExpression('/\b(FROM|JOIN)\s+`?(movement_\w+|captain\w*|player_presence)\b/i', $sql, 'The board never reads player ships.');
        }
    }

    /**
     * @param array<string, array<string, mixed>> $ports
     *
     * @return array<string, int>
     */
    private static function levelCounts(array $ports): array
    {
        $levels = array_count_values(array_map(static fn (array $p): string => (string) $p['level'], array_values($ports)));
        ksort($levels);

        return $levels;
    }

    /** @return array{x:float,z:float} */
    private function approach(string $port): array
    {
        $atlas = json_decode((string) file_get_contents(self::getContainer()->getParameter('app.shared_data_dir').'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR);
        foreach ($atlas['towns'] as $town) {
            if ($town['id'] === $port) {
                return ['x' => (float) $town['approach']['x'], 'z' => (float) $town['approach']['z']];
            }
        }
        self::fail('No town '.$port);
    }

    /** Stores a captain at rest at (x, z) with a dead lease (as VoyageTest does). */
    private function seedAtSea(User $user, float $x, float $z): void
    {
        $userId = (int) $user->getId();
        $intent = Intent::hold(0);
        $store = self::getContainer()->get(MovementStore::class);
        $roster = self::getContainer()->get(CaptainRoster::class);
        $store->withLockedRow(Actor::captain($userId, $roster->ensureActive($userId)), static function (?array $row, int $id) use ($store, $userId, $x, $z, $intent): void {
            $plan = new Plan($id, 'sea:mediterranean', 1, 1, self::T0, new Pose($x, $z, 0, 0), [], self::T0, 'open', ['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze'], $intent);
            $store->save([
                'id' => $id, 'user_id' => $userId, 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null,
                'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 1,
                'intent_seq' => 0, 'intent' => $intent, 'plan' => $plan, 'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => self::T0, 'lease_until_ms' => self::T0,
                'lease_renewed_ms' => self::T0, 'updated_at_ms' => self::T0,
            ]);
        }, create: true);
    }

    private function debugData(): DebugDataHolder
    {
        /** @var DebugDataHolder $holder */
        $holder = self::getContainer()->get('doctrine.debug_data_holder');

        return $holder;
    }

    /** @return list<string> SQL of the queries recorded since the last reset that mention $table */
    private function queries(DebugDataHolder $holder, string $table = 'merchant_assignment'): array
    {
        $sql = [];
        foreach ($holder->getData() as $queries) {
            foreach ($queries as $query) {
                if ('' === $table || str_contains((string) $query['sql'], $table)) {
                    $sql[] = (string) $query['sql'];
                }
            }
        }

        return $sql;
    }
}
