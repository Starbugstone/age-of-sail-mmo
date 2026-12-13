<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use App\Captain\BerthRule;
use App\Captain\CaptainCatalog;
use App\Economy\LedgerAudit;
use App\Entity\User;
use App\Http\RateLimits;
use App\Tests\Captains;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class CaptainApiTest extends WebCase
{
    use ClockSensitiveTrait;

    private const TABLES = ['captain', 'captain_cargo', 'captain_ship_item', 'captain_berth_claim', 'action_receipt', 'ledger_entry'];

    protected function tearDown(): void
    {
        try {
            /** @var LedgerAudit $audit */
            $audit = static::getContainer()->get(LedgerAudit::class);
            self::assertSame([], $audit->checkAll(), 'Ledger invariants hold after every test.');
        } finally {
            parent::tearDown();
        }
    }

    public function testBootstrapNeedsASession(): void
    {
        $this->client->request('GET', '/api/v1/captain');
        self::assertResponseStatusCodeSame(401);
        self::assertSame('unauthenticated', $this->errorCode());
    }

    public function testBootstrapWithoutACaptainWritesNothing(): void
    {
        $user = $this->user('Anne Bonny');
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/captain');
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('no-store', (string) $this->client->getResponse()->headers->get('Cache-Control'));
        $body = $this->json();
        self::assertNull($body['captain']);
        self::assertSame(['id' => $user->getId(), 'displayName' => 'Anne Bonny', 'admin' => false], $body['user']);
        self::assertSame($this->catalog()->rulesVersion(), $body['rulesVersion']);
        self::assertSame(['account' => '/account', 'admin' => null], $body['links']);
        self::assertFalse($body['features']['fishing']);
        self::assertIsInt($body['serverTimeMs']);
        self::assertSame(0, $this->rows('captain'), 'The bootstrap GET never creates a captain.');
    }

    public function testCreateOnceThenReturnTheSameCaptain(): void
    {
        static::mockTime('2026-12-13 10:00:00 UTC');
        $this->client->loginUser($this->user('Mary Read'));

        $this->postJson('/api/v1/captain', ['look' => ['coat' => 'Bordeaux'] + Captains::LOOK]);
        self::assertResponseStatusCodeSame(201);
        $captain = $this->json()['captain'];
        self::assertSame(1, $captain['revision']);
        self::assertSame('Mary Read', $captain['name']);
        self::assertSame('2026-12-13T10:00:00Z', $captain['createdAt']);
        self::assertSame(30000, $captain['purseMinor']);
        self::assertSame('Bordeaux', $captain['look']['coat']);
        self::assertSame(['activeHull' => 'hero-merchant', 'owned' => ['hero-merchant'], 'capacityKg' => 120000, 'holdMassKg' => 0], $captain['ship']);
        self::assertEquals(['enabled' => true, 'oilUnits' => 0, 'storedOilUnits' => 0, 'profitMinor' => 0], $captain['guide']);
        self::assertSame(['dockedAt' => null, 'originId' => 'spawn', 'departedAtMs' => strtotime('2026-12-13 10:00:00 UTC') * 1000, 'source' => 'client-claim'], $captain['berth']);
        self::assertSame('{}', json_encode($captain['hold'] ?: new \stdClass()));

        $this->postJson('/api/v1/captain', ['look' => ['coat' => 'Juniper'] + Captains::LOOK]);
        self::assertResponseStatusCodeSame(200);
        self::assertSame('Bordeaux', $this->json()['captain']['look']['coat'], 'A second commission changes nothing.');
        self::assertSame(1, $this->json()['captain']['revision']);

        self::assertSame(1, $this->rows('captain'));
        self::assertSame(1, $this->rows('action_receipt'));
        self::assertSame([['account' => 'purse', 'asset' => 'silver', 'delta' => 30000, 'balance_after' => 30000, 'counterparty' => 'grant:start']],
            $this->db()->fetchAllAssociative('SELECT account, asset, delta, balance_after, counterparty FROM ledger_entry'));

        $this->client->request('GET', '/api/v1/captain');
        self::assertSame($captain, $this->json()['captain']);
        $this->client->request('GET', '/api/v1/captain?knownRevision=1');
        self::assertSame(['serverTimeMs' => strtotime('2026-12-13 10:00:00 UTC') * 1000, 'unchanged' => true, 'revision' => 1], $this->json());
        $this->client->request('GET', '/api/v1/captain?knownRevision=0');
        self::assertSame(1, $this->json()['captain']['revision']);
    }

    public function testCreateTakesOnlyALookFromTheClient(): void
    {
        $this->client->loginUser($this->user('Jean Lafitte'));
        $this->postJson('/api/v1/captain', ['look' => Captains::LOOK, 'purseMinor' => 99_999_999]);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('invalid_input', $this->errorCode());
        $this->postJson('/api/v1/captain', ['look' => Captains::LOOK, 'save' => ['purseMinor' => 1], 'userId' => 1]);
        self::assertResponseStatusCodeSame(422);
        $this->postJson('/api/v1/captain', ['look' => ['skin' => 'Green'] + Captains::LOOK]);
        self::assertResponseStatusCodeSame(422);
        self::assertArrayHasKey('look.skin', $this->json()['error']['fields']);
        $this->postJson('/api/v1/captain', []);
        self::assertResponseStatusCodeSame(422);
        $this->client->request('POST', '/api/v1/captain', server: ['CONTENT_TYPE' => 'application/json'], content: '{"look":');
        self::assertResponseStatusCodeSame(422);
        self::assertStringNotContainsString('Exception', (string) $this->client->getResponse()->getContent());
        self::assertSame(0, $this->rows('captain'));
    }

    public function testLookAndGuide(): void
    {
        $this->client->loginUser($this->user('Ching Shih'));
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => Captains::LOOK]);
        self::assertResponseStatusCodeSame(404);
        self::assertSame('captain_missing', $this->errorCode());

        $this->commission();
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => ['hat' => false] + Captains::LOOK]);
        self::assertResponseIsSuccessful();
        self::assertFalse($this->json()['captain']['look']['hat']);
        self::assertSame(2, $this->json()['captain']['revision']);

        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => ['hat' => false] + Captains::LOOK]);
        self::assertSame(2, $this->json()['captain']['revision'], 'The same look is a no-op.');

        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => ['hair' => '<b>Ink</b>'] + Captains::LOOK]);
        self::assertResponseStatusCodeSame(422);
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => ['sash' => str_repeat('x', 6000)] + Captains::LOOK]);
        self::assertResponseStatusCodeSame(422);

        $this->sendJson('PUT', '/api/v1/captain/guide', ['enabled' => false]);
        self::assertResponseIsSuccessful();
        self::assertFalse($this->json()['captain']['guide']['enabled']);
        self::assertSame(3, $this->json()['captain']['revision']);
        $this->sendJson('PUT', '/api/v1/captain/guide', ['enabled' => 'no']);
        self::assertResponseStatusCodeSame(422);
        self::assertSame(1, $this->rows('action_receipt'), 'Look and guide write no receipt.');
        self::assertSame(1, $this->rows('ledger_entry'));
    }

    public function testBerthDockUndockAndThePassageBound(): void
    {
        $clock = static::mockTime('2026-12-13 10:00:00 UTC');
        $user = $this->user('Grace O Malley');
        $this->client->loginUser($user);
        $this->commission();
        $fromSpawn = BerthRule::minPassageMs('spawn', 'velastra', $this->catalog());

        $this->dock('velastra');
        self::assertResponseStatusCodeSame(409);
        self::assertSame('passage_too_short', $this->errorCode());
        self::assertSame($fromSpawn, $this->json()['error']['retryAfterMs']);
        self::assertNull($this->json()['captain']['berth']['dockedAt'], 'The refusal carries the current state.');
        $clock->sleep(1);
        $this->dock('velastra');
        self::assertSame('passage_too_short', $this->errorCode());
        self::assertSame(1, \count(array_keys($this->auditTypes(), AuditType::BERTH_REJECTED, true)), 'One audit row per leg.');
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT rejected_docks FROM captain_berth_claim'));

        $clock->sleep((int) ceil($fromSpawn / 1000));
        $this->dock('velastra');
        self::assertResponseIsSuccessful();
        self::assertSame('velastra', $this->json()['captain']['berth']['dockedAt']);
        $revision = $this->json()['captain']['revision'];

        $this->dock('velastra');
        self::assertResponseIsSuccessful();
        self::assertSame($revision, $this->json()['captain']['revision'], 'Docking again is a no-op.');

        $this->dock('torre-grigia');
        self::assertResponseStatusCodeSame(409);
        self::assertSame('already_docked_elsewhere', $this->errorCode());

        $this->postJson('/api/v1/captain/berth', ['action' => 'undock']);
        self::assertResponseIsSuccessful();
        $berth = $this->json()['captain']['berth'];
        self::assertSame([null, 'velastra'], [$berth['dockedAt'], $berth['originId']]);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT rejected_docks FROM captain_berth_claim'), 'A new leg starts.');
        $this->postJson('/api/v1/captain/berth', ['action' => 'undock']);
        self::assertSame($revision + 1, $this->json()['captain']['revision'], 'Undocking at sea is a no-op.');

        $this->dock('velastra');
        self::assertResponseIsSuccessful('Back to the port just left at once.');
        $this->postJson('/api/v1/captain/berth', ['action' => 'undock']);

        $this->dock('torre-grigia');
        self::assertSame('passage_too_short', $this->errorCode());
        self::assertSame(BerthRule::minPassageMs('velastra', 'torre-grigia', $this->catalog()), $this->json()['error']['retryAfterMs']);
        self::assertSame(2, \count(array_keys($this->auditTypes(), AuditType::BERTH_REJECTED, true)), 'A new leg may write a new audit row.');
        self::assertSame(1, $this->rows('ledger_entry'), 'Berth changes write no ledger rows.');
    }

    public function testBerthInputErrors(): void
    {
        $this->client->loginUser($this->user('Henry Every'));
        $this->dock('velastra');
        self::assertResponseStatusCodeSame(404);
        $this->commission();
        $this->dock('atlantis');
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_settlement', $this->errorCode());
        foreach ([['action' => 'teleport'], ['action' => 'dock'], ['action' => 'dock', 'settlementId' => '../etc'], ['action' => 'dock', 'settlementId' => 5], ['action' => 'undock', 'settlementId' => 'velastra'], ['action' => 'dock', 'settlementId' => 'velastra', 'x' => 1]] as $body) {
            $this->postJson('/api/v1/captain/berth', $body);
            self::assertResponseStatusCodeSame(422, json_encode($body, \JSON_THROW_ON_ERROR));
            self::assertSame('invalid_input', $this->errorCode());
        }
        $this->client->request('GET', '/api/v1/captain/berth');
        self::assertResponseStatusCodeSame(405);
    }

    public function testRulesVersionMismatchIsRefusedBeforeAnyChange(): void
    {
        $this->client->loginUser($this->user('Edward Teach'));
        $this->commission();
        $this->postJson('/api/v1/captain/berth', ['action' => 'dock', 'settlementId' => 'velastra'], ['HTTP_X_RULES_VERSION' => 'abcdefabcdef']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('rules_changed', $this->errorCode());
        $this->postJson('/api/v1/captain/berth', ['action' => 'undock'], ['HTTP_X_RULES_VERSION' => $this->catalog()->rulesVersion()]);
        self::assertResponseIsSuccessful();
    }

    public function testDeletingTheAccountDeletesTheCaptain(): void
    {
        $user = $this->user('Stede Bonnet');
        $this->client->loginUser($user);
        $this->commission();
        $this->dock('velastra');
        self::assertSame(1, $this->rows('captain'));

        /** @var EntityManagerInterface $em */
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->remove($em->find(User::class, $user->getId()) ?? self::fail('No user'));
        $em->flush();
        foreach (self::TABLES as $table) {
            self::assertSame(0, $this->rows($table), $table);
        }
    }

    public function testCreationIsRateLimitedBeforeAnyLock(): void
    {
        $user = $this->user('Bartholomew Roberts');
        $this->client->loginUser($user);
        // The test cache is an array reset between requests, so spend the budget in this kernel
        // before its first request.
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        for ($i = 0; $i < 5; ++$i) {
            $limits->captainCreate((int) $user->getId());
        }
        $this->postJson('/api/v1/captain', ['look' => Captains::LOOK]);
        self::assertResponseStatusCodeSame(429);
        self::assertSame('rate_limited', $this->errorCode());
        self::assertTrue($this->client->getResponse()->headers->has('Retry-After'));
        self::assertSame(0, $this->rows('captain'), 'Nothing was written.');
    }

    public function testIdentityComesFromTheSessionOnly(): void
    {
        $other = $this->user('Thomas Tew');
        $this->client->loginUser($other);
        $this->commission();
        $this->client->loginUser($this->user('Olivier Levasseur'));
        $this->sendJson('PUT', '/api/v1/captain/look', ['look' => Captains::LOOK, 'userId' => $other->getId()]);
        self::assertResponseStatusCodeSame(422);
        $this->sendJson('PUT', '/api/v1/captain/guide', ['enabled' => false, 'captainId' => 1]);
        self::assertResponseStatusCodeSame(422);
        $this->client->request('GET', '/api/v1/captain?userId='.$other->getId());
        self::assertNull($this->json()['captain'], 'A query id never selects another captain.');
    }

    private function commission(): void
    {
        $this->postJson('/api/v1/captain', ['look' => Captains::LOOK]);
        self::assertResponseIsSuccessful();
    }

    private function dock(string $settlementId): void
    {
        $this->postJson('/api/v1/captain/berth', ['action' => 'dock', 'settlementId' => $settlementId]);
    }

    private function rows(string $table): int
    {
        return (int) $this->db()->fetchOne('SELECT COUNT(*) FROM '.$table);
    }

    private function catalog(): CaptainCatalog
    {
        /** @var CaptainCatalog */
        return static::getContainer()->get(CaptainCatalog::class);
    }
}
