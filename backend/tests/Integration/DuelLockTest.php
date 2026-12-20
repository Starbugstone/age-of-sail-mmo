<?php

declare(strict_types=1);

namespace App\Tests\Integration;

use App\Economy\LedgerAudit;
use App\Movement\Actor;
use App\Movement\Json;
use App\Movement\Pose;
use App\Tests\Captains;
use App\Tests\KrakenFleet;
use App\Tests\ParallelWorkers;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

final class DuelLockTest extends KernelTestCase
{
    private const T = 1795532400;

    /** @param string|array<string,mixed> $action
     * @return list<string>
     */
    private static function job(Actor $actor, string|array $action, int $offset = 0): array
    {
        $body = is_array($action) ? json_encode(['epoch' => 2] + $action, JSON_THROW_ON_ERROR) : $action;

        return [(string) $actor->userId, (string) $actor->captainId, (string) (self::T + $offset), $body];
    }

    /** @param list<list<string>> $jobs
     * @return list<array<string,mixed>>
     */
    private static function race(array $jobs): array
    {
        return array_map(static fn (string $reply): array => Json::decode($reply), ParallelWorkers::run('duel-worker.php', $jobs));
    }

    public function testCrossedInvitesConcurrentAcceptanceAndOpposingDuplicateShots(): void
    {
        self::bootKernel();
        /** @var Connection $default */
        $default = self::getContainer()->get('doctrine.dbal.default_connection');
        $db = DriverManager::getConnection($default->getParams());
        $users = $actors = [];
        try {
            foreach ([-968000, -967770] as $x) {
                $tag = bin2hex(random_bytes(6));
                $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, 'x', '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", ['duel-'.$tag.'@example.test', 'Ship '.$tag]);
                $users[] = $user = (int) $db->lastInsertId();
                $actors[] = KrakenFleet::outfit($db, $user, new Pose($x, 448000, 0, 0), self::T * 1000);
            }
            [$west, $east] = $actors;
            [$a, $b] = self::race([self::job($west, 'join'), self::job($east, 'join')]);
            $offer = ['order' => 'invite', 'commandId' => 'duel-race-invite'];
            $results = self::race([
                self::job($west, $offer + ['targetId' => $b['plan']['actorId']]),
                self::job($east, $offer + ['targetId' => $a['plan']['actorId']]),
            ]);
            self::assertSame(['duel_busy'], array_column($results, 'error'));
            $winner = isset($results[0]['duel']) ? 0 : 1;
            $id = $results[$winner]['duel']['id'];
            self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE duel_id = ?', [$id]));
            $accept = self::job($actors[1 - $winner], ['order' => 'accept', 'id' => $id, 'revision' => 1, 'commandId' => 'duel-race-accept'], 1);
            [$one, $two] = self::race([$accept, $accept]);
            self::assertSame($one, $two);
            self::assertSame((self::T + 7) * 1000, $one['duel']['startMs']);
            $fire = ['order' => 'fire', 'id' => $id, 'commandId' => 'duel-race-shoot-01'];
            $right = self::job($west, $fire + ['revision' => 1 + $winner, 'side' => 'starboard'], 7);
            $left = self::job($east, $fire + ['revision' => 2 - $winner, 'side' => 'port'], 7);
            $db->beginTransaction();
            try {
                $db->fetchOne('SELECT id FROM duel WHERE id = ? FOR UPDATE', [$id]);
                [$poll] = self::race([self::job($west, 'sync', 5)]);
                self::assertSame('countdown', $poll['duel']['phase'] ?? $poll);
                self::assertSame([['error' => 'busy']], self::race([$right]));
            } finally {
                $db->rollBack();
            }
            [$port, $starboard, $portAgain, $starboardAgain] = self::race([$left, $right, $left, $right]);
            self::assertSame(1, $port['opened']);
            self::assertSame(1, $starboard['opened']);
            self::assertSame($port, $portAgain);
            self::assertSame($starboard, $starboardAgain);
            self::assertSame(4, (int) $db->fetchOne('SELECT COUNT(*) FROM duel_action_receipt WHERE duel_id = ?', [$id]));
            self::assertSame(2, (int) $db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'duel_ammo' AND JSON_VALUE(response, '$.duelId') = ?", [$id]));
            [$p, $q] = self::race([self::job($west, 'sync', 10), self::job($east, 'sync', 10)]);
            foreach ([$p, $q] as $reply) {
                self::assertSame(86, $reply['duel']['hull']);
                self::assertSame(3, $reply['duel']['hits']);
                self::assertSame(7, $reply['duel']['reserve']);
                self::assertCount(2, $reply['duel']['volleys']);
            }
            self::assertSame([], (new LedgerAudit($db, Captains::catalog()))->check((int) $west->captainId, (int) $east->captainId));
            // A lease gap produces a retained result. Even a fresh rejoin may
            // read the immutable report without taking the shared row lock.
            [$ended] = self::race([self::job($west, 'join', 55)]);
            self::assertSame('disconnected', $ended['duel']['result']);
            $db->beginTransaction();
            try {
                $db->fetchOne('SELECT id FROM duel WHERE id = ? FOR UPDATE', [$id]);
                [$replay] = self::race([self::job($east, 'join', 56)]);
                self::assertSame($ended['duel']['resolvedMs'], $replay['duel']['resolvedMs'] ?? $replay);
            } finally {
                $db->rollBack();
            }
        } finally {
            foreach ($users as $user) {
                $db->delete('user_account', ['id' => $user]);
            }
            $db->close();
        }
    }
}
