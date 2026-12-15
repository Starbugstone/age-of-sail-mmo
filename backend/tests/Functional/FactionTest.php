<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Economy\Effects;
use App\Economy\LedgerAudit;
use App\Movement\MovementData;
use App\Movement\Shipping;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class FactionTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/movement/factions';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const NOW = 1797163200000;

    private function target(string $faction, int $ms = self::NOW, ?int $except = null): int
    {
        $pose = static::getContainer()->get(MovementData::class)->spawn();
        foreach (static::getContainer()->get(Shipping::class)->nearbyFleet($pose, $ms) as $entry) {
            $id = -$entry['ship']['id'];
            if ($id !== $except && $entry['range'] <= 1500 && $entry['ship']['faction'] === $faction) {
                return $id;
            }
        }
        self::fail('No '.$faction.' in hailing range of Venice.');
    }

    public function testFactionUsesTheTabCaptainAndReplaysEvenAfterRejoining(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->request('GET', self::API);
        self::assertResponseStatusCodeSame(401);
        $user = $this->user('Canal scout');
        $roster = static::getContainer()->get(CaptainRoster::class);
        $id = $roster->commission($user, 'Canal scout', 'gn-3164603');
        $roster->commission($user, 'Other skipper', 'gn-3164603');
        $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $id];
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', self::JOIN, $pin);
        self::assertResponseIsSuccessful();
        $order = ['commandId' => 'signal-report-1234', 'epoch' => 1, 'targetId' => $this->target('Pirates'), 'action' => 'report', 'sequence' => 0];
        $this->postJson(self::API, $order, $pin);
        self::assertResponseIsSuccessful();
        $first = $this->json();
        self::assertSame(15, $first['standing']['reputation']);
        self::assertSame(300, $first['receipt']['silverMinor']);
        self::assertSame(1, $first['standing']['sequence']);
        self::assertSame(30300, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$id]));
        $this->client->request('GET', self::API);
        self::assertSame(0, $this->json()['standing']['reputation']);
        $this->postJson(self::API, [...$order, 'action' => 'inform'], $pin);
        self::assertSame('idempotency_conflict', $this->errorCode());
        $next = [...$order, 'commandId' => 'signal-tribute-1234', 'action' => 'menace', 'targetId' => $this->target('Merchants')];
        $this->postJson(self::API, $next, $pin);
        self::assertSame('standing_changed', $this->errorCode());
        $next['sequence'] = 1;
        $this->postJson(self::API, $next, $pin);
        self::assertSame('signal_cooldown', $this->errorCode());
        $clock->sleep(40);
        $this->postJson('/api/v1/movement/join', self::JOIN, $pin);
        $this->postJson(self::API, $next, $pin);
        self::assertSame('superseded', $this->errorCode());
        $next['epoch'] = 2;
        $next['targetId'] = $this->target('Merchants', self::NOW + 40000);
        $this->postJson(self::API, $next, $pin);
        self::assertResponseIsSuccessful();
        self::assertSame(0, $this->json()['standing']['reputation']);
        $this->postJson(self::API, $order, $pin);
        self::assertSame($first['receipt'], $this->json()['receipt']);
        self::assertSame(2, $this->json()['standing']['sequence']);
        self::assertSame(30600, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$id]));
        self::assertSame(3, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM ledger_entry'));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->client->loginUser($this->user('Foreign skipper'));
        $this->postJson(self::API, $order, $pin);
        self::assertSame('captain_unknown', $this->errorCode());
    }

    public function testInvalidSignalsNeverCommissionOrMutateACaptain(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Venice lookout'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $order = ['commandId' => 'signal-venice-0001', 'epoch' => 1, 'targetId' => $this->target('Merchants'), 'action' => 'warn', 'sequence' => 0];
        foreach ([['targetId' => 1], ['targetId' => -1.5], ['targetId' => '-3'], ['action' => 'report'], ['silverMinor' => 99], ['epoch' => true], ['sequence' => '0'], ['action' => 'attack'], ['commandId' => 'x']] as $bad) {
            $this->postJson(self::API, [...$order, ...$bad]);
            self::assertResponseStatusCodeSame(422);
        }
        $this->postJson(self::API, [...$order, 'targetId' => $this->target('Pirates'), 'action' => 'inform']);
        self::assertSame('invalid_signal', $this->errorCode());
        $this->postJson(self::API, [...$order, 'targetId' => -1]);
        self::assertSame('out_of_range', $this->errorCode());
        $this->db()->insert('merchant_assignment', ['npc_id' => -$order['targetId'], 'revision' => 1, 'original_route' => intdiv(-$order['targetId'] - 1, 128), 'route_id' => null, 'name' => 'Retired', 'hull_id' => 'lateen-coaster', 'phase_ms' => 0, 'since_ms' => self::NOW, 'trades' => 0]);
        $this->postJson(self::API, $order);
        self::assertSame('out_of_range', $this->errorCode());
        $clock->sleep(60);
        $this->postJson(self::API, $order);
        self::assertSame('lease_expired', $this->errorCode());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT MAX(revision) FROM captain'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM action_receipt'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM ledger_entry'));
    }

    public function testTrustAndUnpaidSignalsPersistAcrossSessionsAndMidnight(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Adriatic scout'));
        $actions = ['menace', 'menace', 'inform', 'inform', 'inform', 'inform', 'report', 'report'];
        $silver = [300, 300, 500, 500, 500, 500, 0, 300];
        foreach ($actions as $sequence => $action) {
            if ($sequence) {
                $clock->sleep(7 === $sequence ? 86400 : 181);
            }
            $this->postJson('/api/v1/movement/join', self::JOIN);
            self::assertResponseIsSuccessful();
            $ms = (int) $clock->now()->format('Uv');
            $target = $this->target('menace' === $action ? 'Merchants' : 'Pirates', $ms);
            $order = ['commandId' => 'voyage-signal-000'.$sequence, 'epoch' => $sequence + 1, 'targetId' => $target, 'action' => $action, 'sequence' => $sequence];
            $this->postJson(self::API, $order);
            self::assertResponseIsSuccessful();
            $response = $this->json();
            self::assertSame($silver[$sequence], $response['receipt']['silverMinor']);
            self::assertCount(min($sequence + 1, 6), $response['standing']['recent']);
            self::assertSame(7 === $sequence ? 1 : min(6, $sequence + 1), $response['standing']['paid']);
        }
        $this->client->request('GET', self::API);
        self::assertSame(-40, $this->json()['standing']['reputation']);
        self::assertSame(32900, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain'));
        self::assertSame(8, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM ledger_entry'));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->client->request('GET', '/account');
        self::assertSelectorTextContains('section[aria-labelledby="captain-h"]', 'Reported a pirate (+15 reputation)');
    }

    public function testFullPurseRollsBackStandingAndLedger(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Black flag'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $order = ['commandId' => 'signal-menace-001', 'epoch' => 1, 'targetId' => $this->target('Merchants'), 'action' => 'menace', 'sequence' => 0];
        $this->postJson(self::API, $order);
        self::assertSame(-15, $this->json()['standing']['reputation']);
        $this->db()->executeStatement('UPDATE captain SET purse_minor = ?', [Effects::MAX_BALANCE]);
        $clock->sleep(35);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $next = ['commandId' => 'signal-report-002', 'epoch' => 2, 'targetId' => $this->target('Merchants', self::NOW + 35000), 'action' => 'warn', 'sequence' => 1];
        $this->postJson(self::API, $next);
        self::assertSame('invalid_signal', $this->errorCode());
        $next['action'] = 'report';
        $next['targetId'] = $this->target('Pirates', self::NOW + 35000);
        $this->postJson(self::API, $next);
        self::assertSame('insufficient_balance', $this->errorCode());
        $this->client->request('GET', self::API);
        self::assertSame(1, $this->json()['standing']['sequence']);
        self::assertSame(-15, $this->json()['standing']['reputation']);
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM ledger_entry'));
        $this->db()->executeStatement('UPDATE captain SET purse_minor = 30300');
        $this->postJson(self::API, $next);
        self::assertResponseIsSuccessful();
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->db()->executeStatement("UPDATE ledger_entry SET counterparty='signal:menace' WHERE counterparty='signal:report'");
        self::assertNotEmpty(static::getContainer()->get(LedgerAudit::class)->checkAll());
    }
}
