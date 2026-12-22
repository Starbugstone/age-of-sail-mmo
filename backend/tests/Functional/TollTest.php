<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Duel\Patrols;
use App\Economy\LedgerAudit;
use App\Faction\TollRules;
use App\Movement\MovementService;
use App\Movement\Shipping;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class TollTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/movement/';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];

    private function sail(bool $offshore = true): int
    {
        $user = $this->user('Trogir trader');
        $id = static::getContainer()->get(CaptainRoster::class)->commission($user, 'Trogir trader', 'gn-3164603');
        $this->db()->update('captain', ['home_port' => 'gn-3188763'], ['id' => $id]);
        $this->client->loginUser($user);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();

        if ($offshore) {
            // Centre of the 160 m circuit of raider 136459.
            $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', 110122, '$.start.z', -209138) WHERE user_id = ?", [$user->getId()]);
        }

        return $id;
    }

    /** @return array<string,mixed>|null */
    private function poll(int $epoch = 1): ?array
    {
        $this->postJson(self::API.'sync', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();
        $row = $this->json()['toll'] ?? null;

        return is_array($row) ? $row : null;
    }

    /** @return array<string,mixed> */
    private function payment(): array
    {
        $row = $this->poll();
        self::assertNotNull($row);
        self::assertSame('open', $row['status']);
        self::assertSame(6000, $row['amountMinor']);

        return ['epoch' => 1, 'commandId' => 'trogir-toll-test-1', 'action' => 'pay', 'targetId' => $row['targetId'], 'issuedMs' => $row['issuedMs']];
    }

    public function testPayOnceAndRejoin(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $order = $this->payment();
        $this->postJson(self::API.'factions/toll', $order);
        self::assertResponseIsSuccessful();
        $receipt = $this->json();
        self::assertSame(24000, $receipt['purseMinor']);
        self::assertArrayNotHasKey('duel', $receipt);
        $this->postJson(self::API.'factions/toll', $order);
        self::assertSame($receipt, $this->json());
        $this->postJson(self::API.'factions/toll', [...$order, 'action' => 'refuse']);
        self::assertSame('idempotency_conflict', $this->errorCode());
        $this->postJson(self::API.'factions/toll', [...$order, 'commandId' => 'trogir-toll-test-2']);
        self::assertSame('toll_closed', $this->errorCode());
        self::assertSame([-6000], array_map('intval', $this->db()->fetchFirstColumn("SELECT delta FROM ledger_entry WHERE counterparty='sink:toll'")));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        self::assertSame([$order['targetId']], $this->poll()['safe'] ?? null);
        self::assertArrayNotHasKey('duel', $this->json());
        $clock->sleep(301);
        $this->postJson(self::API.'join', self::JOIN);
        $again = $this->poll(2);
        self::assertSame($order['targetId'], $again['targetId'] ?? null);
        self::assertSame(4800, $again['amountMinor'] ?? null);
    }

    public function testPurseChangesDoNotRepriceAnOpenDemand(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $order = $this->payment();
        $this->postJson(self::API.'factions', ['commandId' => 'report-during-toll', 'epoch' => 1, 'targetId' => $order['targetId'], 'action' => 'report', 'sequence' => 0]);
        self::assertResponseIsSuccessful();
        self::assertSame($order, $this->payment());
        $this->postJson(self::API.'factions/toll', $order);
        self::assertResponseIsSuccessful();
        self::assertSame(24300, $this->json()['purseMinor']);
    }

    public function testRefusalClosesOnlyThisOffer(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $order = $this->payment();
        $this->postJson(self::API.'factions/toll', [...$order, 'action' => 'refuse']);
        self::assertResponseIsSuccessful();
        self::assertSame(30000, $this->json()['purseMinor']);
        self::assertNull($this->poll());
        $this->postJson(self::API.'factions/toll', [...$order, 'commandId' => 'refused-toll-test-2']);
        self::assertSame('toll_closed', $this->errorCode());
    }

    public function testPassingMerchantDoesNotCancelAnOpenQuote(): void
    {
        $clock = static::mockTime('2026-12-25 01:53:43 UTC');
        $this->sail();
        $order = $this->payment();
        // Five seconds later the timetable puts a merchant closer to the same patrol.
        $clock->sleep(5);
        self::assertSame($order, $this->payment());
        $this->postJson(self::API.'factions/toll', $order);
        self::assertResponseIsSuccessful();
    }

    /** @return iterable<string,array{string,bool,int}> */
    public static function getaways(): iterable
    {
        yield 'oars alone' => ['furled', true, 200];
        yield 'full sail' => ['full', false, 80];
    }

    #[DataProvider('getaways')]
    public function testUnarmedStarterCanEscapeAPatrol(string $sails, bool $oars, int $maxSeconds): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.h', RADIANS(120))");
        $order = $this->payment();
        $this->postJson(self::API.'factions/toll', [...$order, 'action' => 'refuse']);
        self::assertResponseIsSuccessful();
        $fight = $this->json()['duel'];
        self::assertSame(0, $fight['maxRangeM']);
        self::assertSame(0, $fight['pairs']);
        self::assertFalse($fight['canFire']);
        $this->postJson(self::API.'intent', ['epoch' => 1, 'seq' => 1, 'headingDeg' => 120, 'sails' => $sails, 'rowing' => $oars]);
        self::assertResponseIsSuccessful();
        for ($t = 0; $t < $maxSeconds && !$fight['result']; $t += 20) {
            $clock->sleep(20);
            self::assertNull($this->poll());
            $fight = $this->json()['duel'];
        }
        self::assertSame('escaped', $fight['result']);
        self::assertGreaterThan(0, $fight['hull']);
        self::assertSame(0, $fight['fired']);
        self::assertSame(30000, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain'));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty IN ('sink:toll','sink:duel')"));
    }

    public function testLatePayment(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $order = $this->payment();
        $clock->sleep(46);
        $this->postJson(self::API.'join', self::JOIN);
        $this->postJson(self::API.'factions/toll', [...$order, 'epoch' => 2]);
        self::assertSame('toll_closed', $this->errorCode());
        $this->postJson(self::API.'factions/toll', [...$order, 'epoch' => 2, 'action' => 'refuse']);
        self::assertSame('toll_closed', $this->errorCode());
        self::assertSame(30000, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel'));
    }

    public function testPlottedCourseEncountersATollWhileOnlineAndKeepsSailingAfterRefusal(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        // Start outside the departure exclusion zone, then sail across the patrol.
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', 107122, '$.start.z', -206138, '$.start.h', RADIANS(135))");
        $this->postJson(self::API.'voyage', ['epoch' => 1, 'commandId' => 'voyage-through-patrol', 'waypoints' => [['x' => 111122, 'z' => -210138]], 'sails' => 'full']);
        self::assertResponseIsSuccessful();
        for ($i = 0; $i < 25; ++$i) {
            $clock->sleep(15);
            $offer = $this->poll();
            if ($offer) {
                break;
            }
        }
        self::assertSame('open', $offer['status'] ?? null);
        self::assertSame(-136459, $offer['targetId']);
        $this->postJson(self::API.'factions/toll', [...$this->payment(), 'action' => 'refuse']);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('duel', $this->json());
        self::assertNull($this->poll());
        self::assertSame('sailing', $this->json()['voyage']['status']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel'));
    }

    public function testAnchoredCaptainCanRefuseWithoutWeighingAnchor(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $this->db()->executeStatement('UPDATE movement_actor SET anchored = 1');
        $order = $this->payment();
        $this->postJson(self::API.'factions/toll', [...$order, 'action' => 'refuse']);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('duel', $this->json());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel'));
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT anchored FROM movement_actor'));
    }

    public function testARefusalWhileTrollingPreservesTheCast(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        // Reassign a raider to the patrol beside the Ibiza to Mallorca trolling lane.
        $this->db()->insert('merchant_assignment', [
            'npc_id' => 136459, 'revision' => 1, 'original_route' => 1066, 'route_id' => 714,
            'name' => 'Channel raider', 'hull_id' => 'three-mast-trader', 'phase_ms' => 0, 'since_ms' => 1797163200000, 'trades' => 0,
        ]);
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', -1142302, '$.start.z', 139772, '$.start.h', RADIANS(58))");
        $this->postJson(self::API.'intent', ['epoch' => 1, 'seq' => 1, 'headingDeg' => 58, 'sails' => 'full', 'rowing' => false]);
        self::assertResponseIsSuccessful();
        $clock->sleep(6);
        $order = $this->payment();
        $this->postJson('/api/v1/markets/gn-6355023', ['epoch' => 1, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => 'cast', 'commandId' => 'patrol-lane-cast']);
        self::assertResponseIsSuccessful();
        self::assertSame($order, $this->payment());
        $this->postJson(self::API.'factions/toll', [...$order, 'action' => 'refuse']);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('duel', $this->json());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel'));
        self::assertSame('lane-balearic-channel', $this->db()->fetchOne('SELECT cast_ground FROM movement_actor'));
    }

    public function testArmedPatrolRequiresAnActualBatteryOnItsScheduledHull(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $captain = $this->sail();
        $services = static::getContainer();
        [$pose, $now, $ship] = $services->get(MovementService::class)->tollPosition($captain, 1) ?? self::fail('Missing toll position.');
        $at = (int) $now->format('Uv');
        $fleet = $services->get(Shipping::class)->nearbyFleet($pose, $at);
        $patrols = $services->get(Patrols::class);
        self::assertNotNull($patrols->crews($ship, $fleet, -136459, $at));
        self::assertSame(136459, $fleet[0]['ship']['id']);
        $fleet[0]['ship']['hullId'] = 'unarmed-tender';
        self::assertNull($patrols->crews($ship, $fleet, -136459, $at));
    }

    public function testAPatrolTollsNeutralFleetsAndSparesOnlyItsMembers(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sail();
        $this->db()->executeStatement("INSERT INTO fleet_standing (user_id,reputation,paid,signal_sequence,applied_at_ms,recent) SELECT user_id,-15,0,0,0,'[]' FROM captain");
        self::assertNull($this->poll());
        $this->db()->executeStatement('UPDATE fleet_standing SET reputation = -14');
        $this->poll();
        self::assertSame('open', $this->db()->fetchOne('SELECT status FROM pirate_toll'));
    }

    public function testDockedPirateAndOffline(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $id = $this->sail(false);
        self::assertNull($this->poll());
        self::assertNull($this->db()->fetchOne('SELECT last_challenge_ms FROM movement_voyage'));
        $this->postJson(self::API.'dock/gn-3188763', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        self::assertNull($this->poll());
        $this->db()->executeStatement('UPDATE movement_actor SET town_walk = NULL');
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', 110122, '$.start.z', -209138)");
        $this->db()->executeStatement("INSERT INTO fleet_standing (user_id,reputation,paid,signal_sequence,applied_at_ms,recent) SELECT user_id,-15,0,0,0,'[]' FROM captain");
        self::assertNull($this->poll());
        $this->db()->executeStatement('UPDATE fleet_standing SET reputation = 0');
        $this->moveToIonian((int) $this->db()->fetchOne('SELECT id FROM movement_actor'));
        $this->postJson(self::API.'voyage', ['epoch' => 1, 'commandId' => 'trogir-voyage-111', 'waypoints' => [['x' => 369646, 'z' => -246343]], 'sails' => 'full']);
        self::assertResponseIsSuccessful();
        $this->postJson(self::API.'leave', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        self::assertNull(static::getContainer()->get(MovementService::class)->tollPosition($id, 1));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM pirate_toll'));
    }

    public function testOffshoreCatchesHaveCatalogueValueAndKeepTheirSpecies(): void
    {
        $rules = static::getContainer()->get(TollRules::class);
        $effects = $rules->seizure(['fresh-fish' => 2, 'shrieking-eels' => 3, 'bluefin-tuna' => 2], 'Patrol');
        self::assertSame(['hold' => ['shrieking-eels' => -1, 'bluefin-tuna' => -1]], $effects->cargoDeltas);
        self::assertSame(490, $effects->receipt['amountMinor'] ?? null);
    }

    public function testBoundsAndCargo(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $id = $this->sail();
        $rules = static::getContainer()->get(TollRules::class);
        self::assertSame([0, 500, 500, 6000, 10000], array_map($rules->quote(...), [499, 500, 501, 30004, 100000]));
        $this->payment();
        $db = $this->db();
        $db->executeStatement('DELETE FROM pirate_toll');
        $db->update('captain', ['purse_minor' => 499], ['id' => $id]);
        foreach (['wine', 'fresh-fish'] as $good) {
            $db->insert('captain_cargo', ['captain_id' => $id, 'commodity_id' => $good, 'units' => 5, 'cost_minor' => 1000, 'store' => 'hold']);
        }
        $row = $this->poll();
        self::assertSame(435, $row['amountMinor'] ?? null);
        self::assertSame('cargo', $row['status'] ?? null);
        $this->poll();
        self::assertSame(2, (int) $db->fetchOne("SELECT units FROM captain_cargo WHERE commodity_id='fresh-fish'"));
        self::assertSame(400, (int) $db->fetchOne("SELECT cost_minor FROM captain_cargo WHERE commodity_id='fresh-fish'"));
        self::assertSame(5, (int) $db->fetchOne("SELECT units FROM captain_cargo WHERE commodity_id='wine'"));
        self::assertSame(499, (int) $db->fetchOne('SELECT purse_minor FROM captain'));
        self::assertSame(-3, (int) $db->fetchOne("SELECT delta FROM ledger_entry WHERE counterparty='sink:toll'"));
    }
}
