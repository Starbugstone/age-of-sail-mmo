<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Http\RateLimits;
use App\Tests\Factory;

final class SoundPreferencesTest extends WebCase
{
    private const PATH = '/api/v1/me/sound';
    private const DEFAULTS = ['muted' => false, 'volume' => 60, 'ambient' => 100, 'effects' => 100, 'revision' => 0];
    private const MIX = ['muted' => true, 'volume' => 27, 'ambient' => 0, 'effects' => 100, 'revision' => 0];

    public function testTheMixFollowsTheAccountAcrossCaptainsAndFreshSignIns(): void
    {
        $user = $this->user('Anna Rossi');
        $id = $user->getId() ?? throw new \LogicException();
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/auth/session');
        $this->assertSound(self::DEFAULTS);

        /** @var CaptainRoster $roster */
        $roster = static::getContainer()->get(CaptainRoster::class);
        $first = $roster->ensureActive($id);
        $this->fundBank($user);
        $second = $roster->commission($user, 'Bea Rossi', 'gn-3164603');
        $this->sendJson('PUT', self::PATH, ['expectedUserId' => $id, ...self::MIX], ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first]);
        self::assertResponseStatusCodeSame(204);
        $this->client->request('GET', '/api/v1/me', server: ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $second]);
        $saved = [...self::MIX, 'revision' => 1];
        $this->assertSound($saved);

        $this->postJson('/api/v1/auth/logout', []);
        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/login', ['email' => $user->getEmail(), 'password' => Factory::PASSWORD]);
        $this->assertSound($saved);
        $this->client->request('GET', '/api/v1/auth/session');
        $this->assertSound($saved);

        $this->sendJson('PUT', self::PATH, ['expectedUserId' => $id, ...$saved, 'muted' => false]);
        self::assertResponseStatusCodeSame(204);
        $this->client->request('GET', '/api/v1/me');
        $this->assertSound([...$saved, 'muted' => false, 'revision' => 2]);
    }

    public function testStaleTabCannotWriteThroughAChangedCookieOrOverwriteANewerSave(): void
    {
        $anna = $this->user('Anna Rossi');
        $bea = $this->user('Bea Rossi');
        $request = ['expectedUserId' => $anna->getId(), ...self::MIX];
        $this->client->loginUser($bea);
        $this->sendJson('PUT', self::PATH, $request);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('account_changed', $this->errorCode());
        $this->client->request('GET', '/api/v1/me');
        $this->assertSound(self::DEFAULTS);

        $this->client->loginUser($anna);
        $this->sendJson('PUT', self::PATH, $request);
        self::assertResponseStatusCodeSame(204);
        $this->sendJson('PUT', self::PATH, [...$request, 'volume' => 99]);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('sound_changed', $this->errorCode());
        $this->client->request('GET', '/api/v1/me');
        $this->assertSound([...self::MIX, 'revision' => 1]);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$anna->getId()]));
    }

    public function testOnlySignedInPlayersCanSaveACompleteBoundedMix(): void
    {
        $user = $this->user('Anna Rossi');
        $request = ['expectedUserId' => $user->getId(), ...self::MIX];
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseIsSuccessful();
        $this->sendJson('PUT', self::PATH, $request);
        self::assertResponseStatusCodeSame(401);
        $this->client->loginUser($user);
        $this->sendJson('PUT', self::PATH, $request, ['HTTP_ORIGIN' => 'https://other.example']);
        self::assertResponseStatusCodeSame(403);
        foreach ([
            ['muted' => 1], ['muted' => 'false'], ['volume' => '10'], ['volume' => 0.7],
            ['ambient' => -1], ['effects' => 101], ['effects' => null], ['revision' => -1],
            ['expectedUserId' => false], ['captainId' => 17],
        ] as $invalid) {
            $this->sendJson('PUT', self::PATH, [...$request, ...$invalid]);
            self::assertResponseStatusCodeSame(422, (string) json_encode($invalid));
        }
        unset($request['muted']);
        $this->sendJson('PUT', self::PATH, $request);
        self::assertResponseStatusCodeSame(422);
        $this->client->request('GET', '/api/v1/me');
        $this->assertSound(self::DEFAULTS);
    }

    public function testTheWriteLimitIsPerAccountAndRefusesBeforeChangingTheMix(): void
    {
        $user = $this->user('Anna Rossi');
        $other = $this->user('Bea Rossi');
        $this->client->loginUser($user);
        // The test cache resets on every request. Spend the allowance in this kernel first.
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        for ($i = 0; $i < 30; ++$i) {
            $limits->soundWrite((int) $user->getId());
        }
        $limits->soundWrite((int) $other->getId());
        $limits->captainWrite((int) $user->getId());
        $this->sendJson('PUT', self::PATH, ['expectedUserId' => $user->getId(), ...self::MIX]);
        self::assertResponseStatusCodeSame(429);
        self::assertResponseHasHeader('Retry-After');
        $this->client->request('GET', '/api/v1/me');
        $this->assertSound(self::DEFAULTS);
    }

    /** @param array<string, int|bool> $expected */
    private function assertSound(array $expected): void
    {
        self::assertResponseIsSuccessful();
        $user = $this->json()['user'];
        self::assertIsArray($user);
        self::assertSame($expected, $user['sound'] ?? null);
    }
}
