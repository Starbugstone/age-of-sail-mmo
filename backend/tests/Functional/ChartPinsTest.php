<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Chart\ChartPins;
use App\Entity\User;
use App\World\WorldMap;

/**
 * Chart pins (docs/chart-pins.md): each captain keeps their own, a repeated request is the same
 * pin, a town carries one pin per good, and the chart holds no more than the limit.
 */
final class ChartPinsTest extends WebCase
{
    private const PATH = '/api/v1/captain/pins';
    private const VENICE = 'gn-3164603';
    private const NAPLES = 'gn-3172394';
    private const A = '0123456789abcdef0123456789abcdef';
    private const B = 'ffffffffffffffffffffffffffffffff';
    private const C = '11111111111111111111111111111111';

    public function testACaptainPinsChangesAndRemovesAPlace(): void
    {
        $this->captain('Chart Keeper');
        $this->client->request('GET', self::PATH);
        self::assertResponseIsSuccessful();
        self::assertTrue($this->client->getResponse()->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['pins' => [], 'limit' => 100], $this->json());

        $pin = ['x' => 219300, 'z' => -55660, 'icon' => 'alert', 'good' => null, 'port' => null, 'note' => "  Shoals\there \u{202E} "];
        $this->sendJson('PUT', self::PATH.'/'.self::A, $pin);
        self::assertResponseIsSuccessful();
        $stored = ['id' => self::A, 'x' => 219300, 'z' => -55660, 'icon' => 'alert', 'good' => null, 'port' => null, 'note' => 'Shoals here'];
        self::assertSame([$stored], $this->json()['pins']);

        $this->sendJson('PUT', self::PATH.'/'.self::A, $pin);
        self::assertSame([$stored], $this->json()['pins'], 'The same request again is the same pin.');

        $this->sendJson('PUT', self::PATH.'/'.self::A, ['x' => 219300, 'z' => -55660, 'icon' => 'pin', 'good' => 'cork']);
        self::assertSame([[...$stored, 'icon' => 'pin', 'good' => 'cork', 'note' => '']], $this->json()['pins']);

        $this->sendJson('DELETE', self::PATH.'/'.self::A, []);
        self::assertResponseIsSuccessful();
        self::assertSame([], $this->json()['pins']);
        $this->sendJson('DELETE', self::PATH.'/'.self::A, []);
        self::assertResponseIsSuccessful('Removing a pin that is gone is a success.');
    }

    public function testATownCarriesOnePinPerGoodAndSitsOnTheTown(): void
    {
        $this->captain('Cork Factor');
        /** @var WorldMap $world */
        $world = static::getContainer()->get(WorldMap::class);
        $venice = $world->settlement(self::VENICE);
        self::assertNotNull($venice);

        // The client's position is ignored for a town's pin.
        $this->sendJson('PUT', self::PATH.'/'.self::A, ['x' => 1, 'z' => 1, 'icon' => 'pin', 'good' => 'cork', 'port' => self::VENICE]);
        self::assertResponseIsSuccessful();
        $pin = $this->json()['pins'][0];
        self::assertSame([(int) round($venice['pos']['x']), (int) round($venice['pos']['z']), self::VENICE, 'cork'], [$pin['x'], $pin['z'], $pin['port'], $pin['good']]);

        // Another tab pins the same good at the same town under another id: still one pin.
        $this->sendJson('PUT', self::PATH.'/'.self::B, ['icon' => 'pin', 'good' => 'cork', 'port' => self::VENICE, 'note' => 'Cheap in spring']);
        self::assertSame([[self::A, 'Cheap in spring']], array_map(static fn (array $p): array => [$p['id'], $p['note']], $this->json()['pins']));

        $this->sendJson('PUT', self::PATH.'/'.self::B, ['icon' => 'pin', 'good' => 'wine', 'port' => self::VENICE]);
        $this->sendJson('PUT', self::PATH.'/'.self::C, ['icon' => 'star', 'port' => self::VENICE]);
        self::assertSame([[self::A, 'cork'], [self::B, 'wine'], [self::C, null]], array_map(static fn (array $p): array => [$p['id'], $p['good']], $this->json()['pins']));

        // A pin changed to a good the town already shows takes that pin's place.
        $this->sendJson('PUT', self::PATH.'/'.self::C, ['icon' => 'star', 'good' => 'wine', 'port' => self::VENICE]);
        self::assertSame([[self::A, 'cork'], [self::C, 'wine']], array_map(static fn (array $p): array => [$p['id'], $p['good']], $this->json()['pins']));
    }

    public function testEachCaptainKeepsTheirOwnPins(): void
    {
        $owner = $this->user('Two Charts');
        $this->client->loginUser($owner);
        $roster = static::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($owner, 'First Chart', self::VENICE);
        $this->fundBank($owner);
        $second = $roster->commission($owner, 'Second Chart', self::NAPLES);
        $tab = static fn (int $id): array => ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $id];

        $this->sendJson('PUT', self::PATH.'/'.self::A, ['icon' => 'anchor', 'port' => self::VENICE], $tab($first));
        self::assertResponseIsSuccessful();
        // The same id on another captain's chart is another pin.
        $this->sendJson('PUT', self::PATH.'/'.self::A, ['icon' => 'coin', 'port' => self::NAPLES], $tab($second));
        self::assertResponseIsSuccessful();

        $this->client->request('GET', self::PATH, server: $tab($first));
        self::assertSame([['anchor', self::VENICE]], array_map(static fn (array $p): array => [$p['icon'], $p['port']], $this->json()['pins']));
        $this->client->request('GET', self::PATH);
        self::assertSame([['coin', self::NAPLES]], array_map(static fn (array $p): array => [$p['icon'], $p['port']], $this->json()['pins']), 'Without the header a request reads the default captain.');

        $this->sendJson('DELETE', self::PATH.'/'.self::A, [], $tab($second));
        $this->client->request('GET', self::PATH, server: $tab($first));
        self::assertCount(1, $this->json()['pins'], 'Removing a pin leaves the other captain\'s chart alone.');

        $this->client->loginUser($this->captain('Chart Thief'));
        $this->client->request('GET', self::PATH, server: $tab($first));
        self::assertResponseStatusCodeSame(409);
        self::assertSame('captain_unknown', $this->errorCode());
        $this->sendJson('DELETE', self::PATH.'/'.self::A, [], $tab($first));
        self::assertSame('captain_unknown', $this->errorCode());
        $this->client->request('GET', self::PATH);
        self::assertSame([], $this->json()['pins']);
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_chart_pin WHERE captain_id = ?', [$first]));

        // Pins go with their captain.
        $this->db()->delete('captain', ['id' => $first]);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_chart_pin'));
    }

    public function testPinsAreValidatedAndBounded(): void
    {
        $this->captain('Careless Hand');
        $bounds = static::getContainer()->get(WorldMap::class)->region()['bounds'];
        $ok = ['x' => 0, 'z' => 0, 'icon' => 'pin'];
        foreach ([
            'icon' => [...$ok, 'icon' => 'skull'],
            'good' => [...$ok, 'good' => 'gold-bars'],
            'port' => [...$ok, 'port' => 'atlantis'],
            'note' => [...$ok, 'note' => str_repeat('é', 61)],
            'x' => [...$ok, 'x' => (int) $bounds['maxX'] + 1],
            'z' => ['x' => 0, 'z' => 1.5, 'icon' => 'pin'],
            'captainId' => [...$ok, 'captainId' => 1],
        ] as $field => $body) {
            $this->sendJson('PUT', self::PATH.'/'.self::A, $body);
            self::assertResponseStatusCodeSame(422, $field);
            self::assertSame('invalid_input', $this->errorCode());
            self::assertArrayHasKey($field, $this->json()['error']['fields']);
        }
        $this->sendJson('PUT', self::PATH.'/'.self::A, [...$ok, 'note' => str_repeat('é', 60)]);
        self::assertResponseIsSuccessful();
        $this->client->request('PUT', self::PATH.'/'.self::B, server: ['CONTENT_TYPE' => 'application/json'], content: '[1]');
        self::assertResponseStatusCodeSame(422);
        foreach (['short', strtoupper(self::A), self::A.'0'] as $key) {
            $this->sendJson('PUT', self::PATH.'/'.$key, $ok);
            self::assertResponseStatusCodeSame(404, 'A pin id is 32 lowercase hexadecimal characters.');
        }
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_chart_pin'));
    }

    public function testTheChartHoldsNoMoreThanTheLimit(): void
    {
        $user = $this->captain('Busy Chart');
        $captainId = (int) $this->db()->fetchOne('SELECT active_captain_id FROM user_account WHERE id = ?', [$user->getId()]);
        $limit = static::getContainer()->get(ChartPins::class)->limit();
        for ($i = 0; $i < $limit - 1; ++$i) {
            $this->db()->insert('captain_chart_pin', ['captain_id' => $captainId, 'pin_key' => \sprintf('%032x', $i + 1000), 'x' => $i, 'z' => 0, 'glyph' => 'pin', 'note' => '', 'created_at' => '2026-12-16 10:00:00', 'updated_at' => '2026-12-16 10:00:00']);
        }
        $this->sendJson('PUT', self::PATH.'/'.self::A, ['x' => 0, 'z' => 5, 'icon' => 'pin']);
        self::assertResponseIsSuccessful();
        self::assertCount($limit, $this->json()['pins']);

        $this->sendJson('PUT', self::PATH.'/'.self::B, ['x' => 0, 'z' => 6, 'icon' => 'pin']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('pin_limit', $this->errorCode());
        // A full chart still takes changes to the pins it has.
        $this->sendJson('PUT', self::PATH.'/'.self::A, ['x' => 0, 'z' => 5, 'icon' => 'hazard']);
        self::assertResponseIsSuccessful();
        $this->sendJson('DELETE', self::PATH.'/'.self::A, []);
        $this->sendJson('PUT', self::PATH.'/'.self::B, ['x' => 0, 'z' => 6, 'icon' => 'pin']);
        self::assertResponseIsSuccessful();
        self::assertCount($limit, $this->json()['pins']);
    }

    public function testOnlyACaptainKeepsPins(): void
    {
        $this->client->request('GET', self::PATH);
        self::assertResponseStatusCodeSame(401);

        $this->client->loginUser($this->user('No Ship Yet'));
        $this->client->request('GET', self::PATH);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('no_captain', $this->errorCode());
        $this->sendJson('PUT', self::PATH.'/'.self::A, ['x' => 0, 'z' => 0, 'icon' => 'pin']);
        self::assertSame('no_captain', $this->errorCode());

        $this->postJson('/api/v1/auth/logout', []);
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseIsSuccessful();
        $this->sendJson('PUT', self::PATH.'/'.self::A, ['x' => 0, 'z' => 0, 'icon' => 'pin']);
        self::assertResponseStatusCodeSame(401, 'A guest keeps pins in the page only.');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_chart_pin'));
    }

    /** An account with one captain, signed in. */
    private function captain(string $name): User
    {
        $user = $this->user($name);
        $this->client->loginUser($user);
        static::getContainer()->get(CaptainRoster::class)->commission($user, $name.' I', self::VENICE);

        return $user;
    }
}
