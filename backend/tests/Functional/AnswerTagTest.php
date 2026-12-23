<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\User;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** Unchanged reads answer 304 (docs/api.md#unchanged-answers) and never open a read the caller may not make. */
final class AnswerTagTest extends WebCase
{
    use ClockSensitiveTrait;

    private const PIN = '/api/v1/captain/pins/0123456789abcdef0123456789abcdef';
    private const PINS = '/api/v1/captain/pins';

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testAnUnchangedReadIsAnEmpty304UntilItChanges(): void
    {
        $user = $this->sailor('Luca');
        $tag = $this->read($user, self::PINS);
        self::assertStringContainsString('no-store', (string) $this->client->getResponse()->headers->get('Cache-Control'));
        $this->read($user, self::PINS, $tag);
        self::assertResponseStatusCodeSame(304);
        self::assertSame('', $this->client->getResponse()->getContent());
        foreach (['W/'.$tag, rtrim($tag, '"').'-gzip"', rtrim($tag, '"').'-br"'] as $compressed) {
            $this->read($user, self::PINS, $compressed);
            self::assertResponseStatusCodeSame(304);
        }
        foreach (['*', '"x"', $tag.', "other"', trim($tag, '"')] as $odd) {
            $this->read($user, self::PINS, $odd);
            self::assertResponseIsSuccessful('Anything but the tag itself gets the answer.');
        }
        $this->sendJson('PUT', self::PIN, ['x' => 1200, 'z' => -5300, 'icon' => 'hazard', 'good' => null, 'port' => null, 'note' => 'Shoals']);
        self::assertResponseIsSuccessful();
        self::assertNotSame($tag, $this->read($user, self::PINS, $tag));
        self::assertSame('Shoals', $this->json()['pins'][0]['note']);
    }

    public function testTheServerTimeAloneIsNoChange(): void
    {
        $user = $this->sailor('Luca');
        $book = '/api/v1/market-book';
        $tag = $this->read($user, $book);
        $before = $this->json()['serverTimeMs'];
        self::assertSame((string) $before, $this->client->getResponse()->headers->get('X-Server-Time'));
        $this->clock->sleep(5);
        $this->read($user, $book, $tag);
        self::assertResponseStatusCodeSame(304);
        self::assertSame((string) ($before + 5000), $this->client->getResponse()->headers->get('X-Server-Time'));
    }

    public function testAMooredMarketRepeatsUntilSomebodyTrades(): void
    {
        $user = $this->sailor('Luca');
        $port = 'gn-3164603';
        $quay = static::getContainer()->get(\App\World\WorldMap::class)->settlement($port)['quay'] ?? throw new \LogicException('No quay.');
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE)) WHERE user_id = ?", [$quay['x'], $quay['z'], $user->getId()]);
        $tag = $this->read($user, '/api/v1/markets/'.$port);
        self::assertResponseIsSuccessful();
        self::assertArrayHasKey('lines', $this->json()['board']);
        $this->clock->sleep(2);
        $this->read($user, '/api/v1/markets/'.$port, $tag);
        self::assertResponseStatusCodeSame(304);
        $this->postJson('/api/v1/markets/'.$port, ['commodity' => 'grain', 'side' => 'buy', 'units' => 2, 'epoch' => 1, 'commandId' => 'answer-tag-order-0001', 'maxTotal' => 100000]);
        self::assertResponseIsSuccessful();
        self::assertFalse($this->client->getResponse()->headers->has('ETag'), 'An order is never a cached answer.');
        self::assertNotSame($tag, $this->read($user, '/api/v1/markets/'.$port, $tag));
        self::assertResponseIsSuccessful();
    }

    public function testATagOpensNothing(): void
    {
        $luca = $this->sailor('Luca');
        $bianca = $this->sailor('Bianca');
        $this->client->loginUser($luca);
        $this->sendJson('PUT', self::PIN, ['x' => 1200, 'z' => -5300, 'icon' => 'hazard', 'good' => null, 'port' => null, 'note' => 'Private shoals']);
        $tag = $this->read($luca, self::PINS);
        // Another captain with a copied tag reads their own chart.
        $this->read($bianca, self::PINS, $tag);
        self::assertSame([], $this->json()['pins']);
        // Naming the other account's captain is refused before any tag is compared.
        $theirs = (string) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE user_id = ?', [$luca->getId()]);
        $this->client->request('GET', self::PINS, server: ['HTTP_ACCEPT' => 'application/json', 'HTTP_IF_NONE_MATCH' => $tag, 'HTTP_X_MAESTRALE_CAPTAIN' => $theirs]);
        self::assertSame('captain_unknown', $this->errorCode());
        self::assertFalse($this->client->getResponse()->headers->has('ETag'));
        // A signed-out browser too.
        $this->client->restart();
        $this->client->request('GET', self::PINS, server: ['HTTP_ACCEPT' => 'application/json', 'HTTP_IF_NONE_MATCH' => $tag]);
        self::assertResponseStatusCodeSame(401);
    }

    private function sailor(string $name): User
    {
        $user = $this->user($name);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();

        return $user;
    }

    private function read(User $user, string $path, ?string $tag = null): string
    {
        $this->client->loginUser($user);
        $this->client->request('GET', $path, server: ['HTTP_ACCEPT' => 'application/json', ...(null === $tag ? [] : ['HTTP_IF_NONE_MATCH' => $tag])]);

        return (string) $this->client->getResponse()->headers->get('ETag');
    }
}
