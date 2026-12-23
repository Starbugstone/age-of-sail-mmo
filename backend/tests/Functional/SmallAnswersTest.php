<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\User;
use App\Movement\Pose;
use App\Movement\Shipping;
use App\Movement\SyncParts;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** Polls that carry only what changed (docs/movement-sync.md#small-answers): same checks, same content. */
final class SmallAnswersTest extends WebCase
{
    use ClockSensitiveTrait;

    /** What a ship may tell the others. Anything else on a captain is private. */
    private const PUBLIC_SHIP = ['actorId', 'kind', 'name', 'hullId', 'plan', 'gunPairs', 'wear', 'dress', 'town', 'away', 'offlineVoyage', 'hailing'];

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testAnUnchangedPollCarriesOnlyItsTimesAndStillKeepsTheLease(): void
    {
        [$a] = $this->pair();
        $have = $this->tags($this->poll($a, 1, ''));
        $quiet = $this->poll($a, 1, $have);
        self::assertSame(['serverTimeMs', 'leaseUntilMs', 'nextPollMs'], array_keys($quiet));
        $this->clock->sleep(25);
        $later = $this->poll($a, 1, $have);
        self::assertGreaterThan($quiet['leaseUntilMs'], $later['leaseUntilMs'], 'A short answer renews the lease like a long one.');
    }

    public function testThePartsSpellTheWholeAnswer(): void
    {
        [$a, $b] = $this->pair();
        $this->steer($b, 1, 45);
        $this->client->loginUser($a);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        $whole = $this->json();
        $answer = $this->poll($a, 1, '');
        $told = [];
        foreach ($this->sections($answer) as [$section, $value]) {
            $told[$section][] = $value;
        }
        self::assertCount(\count($whole['roster']), $told['ship']);
        foreach ($whole['roster'] as $i => $ship) {
            $plan = $ship['plan'];
            $legs = array_map(static fn (array $l): array => [$l['ms'], $l['w'], $l['vt'], $l['tau'], $l['s']], $plan['legs']);
            self::assertSame($plan['endMs'], $plan['t0'] + array_sum(array_column($plan['legs'], 'ms')), 'The tab works out the end from the legs.');
            $ship['plan'] = [$plan['epoch'], $plan['rev'], $plan['t0'], $plan['end'], array_values($plan['start']), $legs];
            self::assertEquals($ship, $told['ship'][$i]);
        }
        self::assertSame($whole['sea']['merchants'], $told['merchant'] ?? []);
        unset($whole['sea']['merchants'], $whole['plan']['wind']);
        self::assertSame($whole['sea'], $told['sea'][0]);
        self::assertSame($whole['plan'], $told['plan'][0]);
        foreach (array_diff_key($whole, array_flip(['serverTimeMs', 'leaseUntilMs', 'nextPollMs', 'roster', 'sea', 'plan'])) as $name => $value) {
            self::assertSame($value, $told[$name][0], $name);
        }
    }

    public function testOnlyTheShipThatTurnedTravels(): void
    {
        [$a, $b] = $this->pair();
        $have = $this->tags($this->poll($a, 1, ''));
        $this->steer($b, 1, 45);
        $answer = $this->poll($a, 1, $have);
        $new = $this->sections($answer);
        self::assertCount(1, $new);
        self::assertSame('ship', $new[0][0]);
        self::assertSame($this->actorId($b), $new[0][1]['actorId']);
        self::assertSame([], $this->sections($this->poll($a, 1, $answer['tags'])), 'Then it is held too.');
        self::assertCount(1, $this->sections($this->poll($a, 1, $have)), 'An answer that got lost is sent again.');
    }

    public function testInventedPartsHideNothingAndBrokenOnesAreRefused(): void
    {
        [$a] = $this->pair();
        $whole = $this->poll($a, 1, '');
        self::assertSame($whole['parts'], $this->poll($a, 1, 'AAAAAA______')['parts']);
        foreach (['short', 'AAAA A', "AAAAA\n", str_repeat('A', 966), 7, ['AAAAAA'], true] as $have) {
            $this->client->loginUser($a);
            $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => $have]);
            self::assertResponseStatusCodeSame(422);
        }
        foreach ([null, 0, -1, '1', 1.5, 2000000001] as $epoch) {
            $this->postJson('/api/v1/movement/sync', ['epoch' => $epoch, 'have' => '']);
            self::assertResponseStatusCodeSame(422);
        }
    }

    public function testHeldPartsOpenNoClosedDoor(): void
    {
        [$a, $b] = $this->pair();
        $have = $this->tags($this->poll($a, 1, ''));
        // A poll recorded from the first tab, replayed after a second tab took the helm.
        $this->join($a);
        $this->poll($a, 1, $have);
        self::assertSame('superseded', $this->errorCode());
        // An epoch nobody was given.
        $this->poll($a, 9, $have);
        self::assertResponseStatusCodeSame(409);
        // Another account with the same names gets its own ship.
        $own = $this->sections($this->poll($b, 1, $have));
        self::assertSame([$this->actorId($b)], array_column(array_column(array_filter($own, static fn (array $p): bool => 'plan' === $p[0]), 1), 'actorId'));
        // Another account naming the first one's captain.
        $theirs = (string) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE user_id = ?', [$a->getId()]);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 2, 'have' => $have], ['HTTP_X_MAESTRALE_CAPTAIN' => $theirs]);
        self::assertSame('captain_unknown', $this->errorCode());
        // A dead lease.
        $this->clock->sleep(51);
        $this->poll($a, 2, $have);
        self::assertSame('lease_expired', $this->errorCode());
        // No session.
        $this->client->restart();
        $this->postJson('/api/v1/movement/sync', ['epoch' => 2, 'have' => $have]);
        self::assertResponseStatusCodeSame(401);
    }

    public function testOtherShipsTellNothingPrivate(): void
    {
        [$a, $b] = $this->pair();
        $this->db()->executeStatement('UPDATE captain SET purse_minor = 7654321 WHERE user_id = ?', [$b->getId()]);
        $answer = $this->poll($a, 1, '');
        $ships = array_values(array_filter($this->sections($answer), static fn (array $p): bool => 'ship' === $p[0]));
        self::assertCount(1, $ships);
        self::assertSame([], array_diff(array_keys($ships[0][1]), self::PUBLIC_SHIP));
        self::assertStringNotContainsString('7654321', (string) $this->client->getResponse()->getContent());
        $sections = array_count_values(array_column($this->sections($answer), 0));
        foreach (['plan', 'standing', 'sea', 'wind'] as $own) {
            self::assertSame(1, $sections[$own] ?? 0, $own.' is the caller\'s own, once.');
        }
    }

    public function testPollsSlowDownOnlyWhileNothingIsNear(): void
    {
        [$a, $b] = $this->pair();
        self::assertSame(3000, $this->poll($a, 1, '')['nextPollMs']);
        [$x, $z] = $this->emptyWater();
        $this->place($a, $x, $z);
        $alone = $this->poll($a, 1, '');
        self::assertSame(6000, $alone['nextPollMs']);
        self::assertNotContains('ship', array_column($this->sections($alone), 0));
        // Beyond the interest radius, inside the quiet one: not in the answer yet, but the pace is up.
        $this->place($b, $x + 4000, $z);
        $near = $this->poll($a, 1, '');
        self::assertSame(3000, $near['nextPollMs']);
        self::assertNotContains('ship', array_column($this->sections($near), 0));
        $this->place($b, $x + 2900, $z);
        self::assertContains('ship', array_column($this->sections($this->poll($a, 1, '')), 0));
    }

    /** @return array{int, int} open sea without a trader or a fishing boat for miles */
    private function emptyWater(): array
    {
        $shipping = static::getContainer()->get(Shipping::class);
        $now = (int) $this->clock->now()->format('Uv');
        for ($x = 1000000; $x < 1300000; $x += 20000) {
            $shipping->nearbyFleet(new Pose($x, -263500, 0, 0), $now, nearest: $nearest);
            if ($nearest > 9000) {
                return [$x, -263500];
            }
        }
        self::fail('No empty water.');
    }

    private function place(User $user, int $x, int $z): void
    {
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS SIGNED), '$.start.z', CAST(? AS SIGNED), '$.legs', JSON_ARRAY()) WHERE user_id = ?", [$x, $z, $user->getId()]);
    }

    /** @return array{User, User} two captains side by side at the spawn */
    private function pair(): array
    {
        $a = $this->user('Luca');
        $b = $this->user('Bianca');
        $this->join($a);
        $this->join($b);

        return [$a, $b];
    }

    private function join(User $user): void
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
    }

    private function steer(User $user, int $epoch, int $heading): void
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/intent', ['epoch' => $epoch, 'seq' => 1, 'headingDeg' => $heading, 'sails' => 'full', 'rowing' => false]);
        self::assertResponseIsSuccessful();
    }

    /** @return array<string, mixed> */
    private function poll(User $user, int $epoch, string $have): array
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $epoch, 'have' => $have]);

        return $this->json();
    }

    /** @param array<string, mixed> $answer */
    private function tags(array $answer): string
    {
        self::assertIsString($answer['tags'] ?? null);
        self::assertSame(0, \strlen($answer['tags']) % SyncParts::TAG);

        return $answer['tags'];
    }

    /**
     * @param array<string, mixed> $answer
     *
     * @return list<array{string, mixed}>
     */
    private function sections(array $answer): array
    {
        /** @var array<string, array{string, mixed}> $parts */
        $parts = $answer['parts'] ?? [];

        return array_values($parts);
    }

    private function actorId(User $user): int
    {
        return (int) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE user_id = ?', [$user->getId()]);
    }
}
