<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Controller\Admin\WorldController;
use Doctrine\DBAL\Connection;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class AdminWorldShipsTest extends WebCase
{
    use ClockSensitiveTrait;

    private const NOW_MS = 1797163200000;

    public function testOnlyAdministratorsSeeShips(): void
    {
        $this->client->request('GET', '/admin/world/ships.json');
        self::assertResponseRedirects('/login');

        $this->client->loginUser($this->user('Plain Sailor'));
        $this->client->request('GET', '/admin/world/ships.json');
        self::assertResponseStatusCodeSame(403);
    }

    public function testListsShipsWithALiveLeaseAndTheirPlans(): void
    {
        static::mockTime('@'.intdiv(self::NOW_MS, 1000));
        $live = $this->user('Anne Bonny');
        $expired = $this->user('Mary Read');
        $plan = $this->plan($live->getId() ?? 0, self::NOW_MS - 2000, 'coast');
        $this->insertActor($live->getId() ?? 0, $plan, self::NOW_MS + 30000);
        $this->insertActor($expired->getId() ?? 0, $this->plan($expired->getId() ?? 0, self::NOW_MS - 60000, 'lease'), self::NOW_MS - 1);

        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/world/ships.json');
        self::assertResponseIsSuccessful();
        // Symfony's session listener adds max-age=0, must-revalidate, private; no-store must survive.
        self::assertStringContainsString('no-store', (string) $this->client->getResponse()->headers->get('Cache-Control'));

        $data = $this->json();
        self::assertSame(self::NOW_MS, $data['serverTimeMs']);
        self::assertFalse($data['truncated']);
        self::assertIsArray($data['ships']);
        self::assertCount(1, $data['ships'], 'An expired lease is not listed.');
        $ship = $data['ships'][0];
        self::assertIsArray($ship);
        self::assertSame(['userId', 'name', 'hullId', 'sceneId', 'plan', 'leaseUntilMs'], array_keys($ship));
        self::assertSame($live->getId(), $ship['userId']);
        self::assertSame('Anne Bonny', $ship['name']);
        self::assertSame('lateen-coaster', $ship['hullId']);
        self::assertSame('sea:mediterranean', $ship['sceneId']);
        self::assertSame(self::NOW_MS + 30000, $ship['leaseUntilMs']);
        self::assertEquals($plan, $ship['plan'], 'The plan is sent exactly as stored.');

        $raw = (string) $this->client->getResponse()->getContent();
        self::assertStringNotContainsString('@example.test', $raw, 'The ship feed carries no email.');
        self::assertStringNotContainsString('Mary Read', $raw);
    }

    public function testTheListIsBounded(): void
    {
        static::mockTime('@'.intdiv(self::NOW_MS, 1000));
        $db = $this->db();
        for ($i = 0; $i <= WorldController::MAX_SHIPS; ++$i) {
            $db->insert('user_account', [
                'email' => \sprintf('captain%03d@example.test', $i),
                'display_name' => \sprintf('Captain %03d', $i),
                'password' => 'x',
                'roles' => '[]',
                'created_at' => '2026-12-01 10:00:00',
            ]);
            $id = (int) $db->lastInsertId();
            $this->insertActor($id, $this->plan($id, self::NOW_MS - 1000, 'open'), self::NOW_MS + 30000);
        }

        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/world/ships.json');
        self::assertResponseIsSuccessful();
        $data = $this->json();
        self::assertTrue($data['truncated']);
        self::assertIsArray($data['ships']);
        self::assertCount(WorldController::MAX_SHIPS, $data['ships']);
    }

    /** @return array<string, mixed> */
    private function plan(int $actorId, int $t0, string $end): array
    {
        $legs = [
            ['ms' => 900, 'w' => -0.25, 'vt' => 4.1, 'tau' => 13, 's' => 1.35],
            ['ms' => 28200, 'w' => 0, 'vt' => 4.9, 'tau' => 4.4, 's' => 4.3],
        ];

        return [
            'v' => 1, 'actorId' => $actorId, 'sceneId' => 'sea:mediterranean', 'epoch' => 3, 'rev' => 17,
            't0' => $t0,
            'start' => ['x' => 400.5, 'z' => -200.25, 'h' => 0.07516, 'v' => 4.4],
            'legs' => $legs,
            'endMs' => $t0 + 29100,
            'end' => $end,
            'wind' => ['rev' => 4471, 'fromDeg' => 244, 'kn' => 13, 'sea' => 'breeze'],
            'intent' => ['seq' => 4, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false],
        ];
    }

    /** @param array<string, mixed> $plan */
    private function insertActor(int $userId, array $plan, int $leaseUntilMs): void
    {
        $endMs = $plan['endMs'];
        self::assertIsInt($endMs);
        $this->db()->insert('movement_actor', [
            'user_id' => $userId,
            'scene_id' => 'sea:mediterranean',
            'hull_id' => 'lateen-coaster',
            'load_permille' => 0,
            'epoch' => 3,
            'revision' => 17,
            'intent_seq' => 4,
            'intent' => json_encode($plan['intent'], \JSON_THROW_ON_ERROR),
            'plan' => json_encode($plan, \JSON_THROW_ON_ERROR),
            'plan_end_ms' => $endMs,
            'lease_until_ms' => $leaseUntilMs,
            'lease_renewed_ms' => self::NOW_MS - 1000,
            'updated_at_ms' => self::NOW_MS - 1000,
        ]);
    }

    private function db(): Connection
    {
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');

        return $db;
    }
}
