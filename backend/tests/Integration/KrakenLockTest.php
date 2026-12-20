<?php

declare(strict_types=1);

namespace App\Tests\Integration;

use App\Economy\LedgerAudit;
use App\Kraken\Schedule;
use App\Movement\Pose;
use App\Tests\Captains;
use App\Tests\KrakenFleet;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Process\Process;

final class KrakenLockTest extends KernelTestCase
{
    /** @param list<array{user_id:int,captain_id:int}> $actors */
    private function race(array $actors, int $window, string $stage): void
    {
        $workers = [];
        $barrier = tmpfile();
        self::assertIsResource($barrier);
        $file = stream_get_meta_data($barrier)['uri'] ?? throw new \LogicException('The process barrier needs a file.');
        self::assertTrue(flock($barrier, LOCK_EX));
        try {
            foreach ($actors as $a) {
                $workers[] = $worker = new Process([PHP_BINARY, __DIR__.'/../kraken-worker.php', (string) $a['user_id'], (string) $a['captain_id'], (string) $window, $stage, $file]);
                $worker->setTimeout(15);
                $worker->start();
            }
            foreach ($workers as $worker) {
                while ($worker->isRunning() && !str_contains($worker->getOutput(), 'ready')) {
                    $worker->checkTimeout();
                    usleep(1000);
                }
                self::assertStringContainsString('ready', $worker->getOutput(), $worker->getErrorOutput());
            }
            self::assertTrue(flock($barrier, LOCK_UN));
            foreach ($workers as $worker) {
                self::assertSame(0, $worker->wait(), $worker->getErrorOutput());
            }
        } finally {
            foreach ($workers as $worker) {
                $worker->stop(0);
            }
            fclose($barrier);
        }
    }

    public function testRacingJoinsFinalHitsAndPayoutsUseOneEventAndOneCreditPerShip(): void
    {
        self::bootKernel();
        /** @var Connection $default */
        $default = self::getContainer()->get('doctrine.dbal.default_connection');
        $db = DriverManager::getConnection($default->getParams());
        $area = self::getContainer()->get(Schedule::class)->window(62356);
        $window = $area['startsMs'];
        $limit = $area['maxParticipants'];
        self::assertFalse($db->fetchOne('SELECT 1 FROM encounter WHERE starts_ms = ?', [$window]));
        $actors = $users = [];
        try {
            for ($i = 0; $i < $limit + 2; ++$i) {
                $tag = bin2hex(random_bytes(6));
                $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, 'x', '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", ['lock-'.$tag.'@example.test', 'Ship '.$tag]);
                $users[] = $user = (int) $db->lastInsertId();
                $actor = KrakenFleet::outfit($db, $user, new Pose($area['x'], $area['z'], 0, 0), $window);
                $actors[] = ['user_id' => $user, 'captain_id' => (int) $actor->captainId];
            }
            $this->race($actors, $window, 'join');
            self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM encounter WHERE starts_ms = ?', [$window]));
            /** @var list<array{user_id:int,captain_id:int,id:int}> $joined */
            $joined = $db->fetchAllAssociative('SELECT m.user_id, m.captain_id, m.id FROM movement_actor m JOIN encounter_participant p ON m.id = p.actor_id WHERE p.starts_ms = ? ORDER BY m.id', [$window]);
            self::assertCount($limit, $joined);
            $db->beginTransaction();
            try {
                $db->fetchOne('SELECT starts_ms FROM encounter WHERE starts_ms = ? FOR UPDATE', [$window]);
                $this->race([$joined[0]], $window, 'busy');
            } finally {
                $db->rollBack();
            }
            $db->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.strength', 2, '$.area.rewardSilver', 100, '$.area.rewardPerExtraSilver', 0) WHERE starts_ms = ?", [$window]);
            $db->executeStatement("UPDATE encounter_participant SET state = JSON_SET(state, '$.status', 'sunk', '$.hull', 0) WHERE starts_ms = ? AND actor_id = ?", [$window, $joined[2]['id']]);
            $db->executeStatement("UPDATE encounter_participant SET state = JSON_SET(state, '$.status', 'withdrawn') WHERE starts_ms = ? AND actor_id = ?", [$window, $joined[3]['id']]);
            $this->race([$joined[0], $joined[0], $joined[1]], $window, 'fire');
            self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM encounter_action_receipt WHERE starts_ms = ?', [$window]));
            // The first winner is trading. All other purses, including that of
            // the sunk ship, should settle immediately despite the row lock.
            $db->beginTransaction();
            try {
                $db->fetchOne('SELECT id FROM captain WHERE id = ? FOR UPDATE', [$joined[0]['captain_id']]);
                $this->race(array_slice($joined, 1), $window, 'resolve');
                self::assertSame([(int) $joined[0]['id']], array_map('intval', $db->fetchFirstColumn('SELECT actor_id FROM encounter_settlement WHERE starts_ms = ? AND paid_ms IS NULL', [$window])));
            } finally {
                $db->rollBack();
            }
            $this->race([$joined[0], $joined[1]], $window, 'resolve');
            $eligible = $limit - 1;
            $shares = array_fill(0, $limit, 100 * intdiv(100 + $eligible - 1, $eligible));
            $shares[3] = 0;
            self::assertSame($shares, array_map('intval', $db->fetchFirstColumn('SELECT share_minor FROM encounter_settlement WHERE starts_ms = ? AND paid_ms IS NOT NULL ORDER BY actor_id', [$window])));
            self::assertSame(1, (int) $db->fetchOne("SELECT COUNT(*) FROM encounter_event WHERE starts_ms = ? AND JSON_VALUE(event, '$.kind') = 'hit'", [$window]));
            self::assertSame($eligible, (int) $db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_prize' AND JSON_VALUE(response, '$.encounterId') = ?", [$window]));
            self::assertSame(2, (int) $db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_ammo' AND JSON_VALUE(response, '$.encounterId') = ?", [$window]));
            self::assertSame([], (new LedgerAudit($db, Captains::catalog()))->check($actors[0]['captain_id'], $actors[$limit + 1]['captain_id']));
        } finally {
            $db->delete('encounter', ['starts_ms' => $window]);
            foreach ($users as $user) {
                $db->delete('user_account', ['id' => $user]);
            }
            $db->close();
        }
    }
}
