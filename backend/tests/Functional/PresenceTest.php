<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class PresenceTest extends WebCase
{
    use ClockSensitiveTrait;

    public function testRequiresSignIn(): void
    {
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'sea:mediterranean', 'x' => 0, 'z' => 0, 'headingDeg' => 0]);
        self::assertResponseStatusCodeSame(401);
    }

    public function testStoresThrottlesAndRejectsJumps(): void
    {
        $clock = static::mockTime('2026-12-13 10:00:00 UTC');
        $this->client->loginUser($this->user('Ching Shih'));

        $this->report(100, -500, 370);
        self::assertResponseIsSuccessful();
        self::assertSame('stored', $this->json()['outcome']);
        self::assertSame(strtotime('2026-12-13 10:00:00 UTC') * 1000, $this->json()['serverTimeMs']);
        self::assertSame(3000, $this->json()['nextPollMs']);
        self::assertSame(10.0, $this->players()[0]['headingDeg'], 'Heading is normalised to [0, 360).');

        $clock->sleep(1);
        $this->report(110, -500);
        self::assertSame('throttled', $this->json()['outcome']);
        self::assertSame(100.0, $this->players()[0]['x']);

        // 3 s later: 100 m is plausible, 5 km is not.
        $clock->sleep(2);
        $this->report(200, -500);
        self::assertSame('stored', $this->json()['outcome']);
        $clock->sleep(3);
        $this->report(3000, 3000);
        self::assertSame('rejected_jump', $this->json()['outcome']);
        $clock->sleep(3);
        $this->report(3000, 3000);
        self::assertSame('rejected_jump', $this->json()['outcome']);
        $player = $this->players()[0];
        self::assertSame(200.0, $player['x'], 'The last plausible position is kept.');
        self::assertSame(2, $player['rejectedReports']);
        self::assertSame(1, \count(array_filter($this->auditTypes(), static fn (string $t): bool => AuditType::PRESENCE_REJECTED === $t)), 'One audit row per lease.');

        // Enough time for the distance at the sea speed limit: the move is accepted.
        $clock->sleep(90);
        $this->report(3000, 3000);
        self::assertSame('stored', $this->json()['outcome']);

        // A scene change is not a jump.
        $clock->sleep(3);
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'port:gn-3164603', 'x' => 5, 'z' => 12, 'headingDeg' => 90]);
        self::assertSame('stored', $this->json()['outcome']);
    }

    public function testExpiredLeaseHidesThePlayerAndAcceptsANewStart(): void
    {
        $clock = static::mockTime('2026-12-13 10:00:00 UTC');
        $this->client->loginUser($this->user('Henry Every'));
        $this->report(0, 0);
        $clock->sleep(36);
        self::assertSame([], $this->players());
        $this->report(3500, -3500);
        self::assertSame('stored', $this->json()['outcome']);
    }

    public function testRejectsUnknownScenesAndPositionsOffTheChart(): void
    {
        $this->client->loginUser($this->user('William Kidd'));
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'sea:atlantic', 'x' => 0, 'z' => 0, 'headingDeg' => 0]);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('scene_unknown', $this->errorCode());
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'port:atlantis', 'x' => 0, 'z' => 0, 'headingDeg' => 0]);
        self::assertSame('scene_unknown', $this->errorCode());
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'sea:mediterranean', 'x' => 1929871, 'z' => 0, 'headingDeg' => 0]);
        self::assertSame('position_out_of_bounds', $this->errorCode());
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'SEA; DROP', 'x' => 0, 'z' => 0, 'headingDeg' => 0]);
        self::assertSame('invalid_input', $this->errorCode());
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'sea:mediterranean', 'x' => 'east', 'z' => 0, 'headingDeg' => 0]);
        self::assertResponseStatusCodeSame(422);
    }

    public function testLogoutRemovesPresence(): void
    {
        $this->client->loginUser($this->user('Olivier Levasseur'));
        $this->report(0, 0);
        self::assertCount(1, $this->players());
        $this->postJson('/api/v1/auth/logout', []);
        self::assertSame([], $this->players());
    }

    private function report(float $x, float $z, float $heading = 45): void
    {
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'sea:mediterranean', 'x' => $x, 'z' => $z, 'headingDeg' => $heading, 'speedKn' => 6.5]);
    }

    /** @return list<array<string, mixed>> */
    private function players(): array
    {
        /** @var \App\Presence\PresenceStore $store */
        $store = static::getContainer()->get(\App\Presence\PresenceStore::class);

        return $store->live((int) Clock::get()->now()->format('Uv'), 10);
    }
}
