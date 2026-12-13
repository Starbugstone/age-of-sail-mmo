<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainCatalog;
use App\Economy\LedgerAudit;
use App\Entity\User;
use App\Http\RateLimits;
use App\Tests\Captains;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Clock\MockClock;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class EconomyApiTest extends WebCase
{
    use ClockSensitiveTrait;

    /** Longer than any passage between the lab harbours at the interim speed cap. */
    private const PASSAGE_S = 600;

    private MockClock $clock;
    private int $keys = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $clock = static::mockTime('2026-12-13 10:00:00 UTC');
        self::assertInstanceOf(MockClock::class, $clock);
        $this->clock = $clock;
    }

    protected function tearDown(): void
    {
        try {
            /** @var LedgerAudit $audit */
            $audit = static::getContainer()->get(LedgerAudit::class);
            self::assertSame([], $audit->checkAll(), 'Ledger invariants 1 to 8 hold after every test.');
        } finally {
            parent::tearDown();
        }
    }

    public function testBuyAtVelastraThenSellAtTorreGrigiaWithReplayAndConflict(): void
    {
        $this->signInWithCaptain('Grace O Malley');
        $this->trade('velastra', 'buy', 'olive-oil', 40);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_docked', $this->errorCode());
        self::assertSame(30000, $this->json()['captain']['purseMinor'], 'Refusals carry the captain.');

        $this->sailTo('velastra');
        $key = $this->key();
        $this->trade('velastra', 'buy', 'olive-oil', 40, 7200, $key);
        self::assertResponseIsSuccessful();
        $first = $this->json();
        self::assertFalse($first['replayed']);
        $receipt = $first['receipt'];
        self::assertSame(['trade', 'buy', 'velastra', 'olive-oil', 40, 180, 7200, $key], [$receipt['kind'], $receipt['side'], $receipt['settlementId'], $receipt['commodityId'], $receipt['quantity'], $receipt['unitPriceMinor'], $receipt['totalMinor'], $receipt['commandId']]);
        self::assertSame($first['captain']['revision'], $receipt['revisionAfter']);
        self::assertSame(22800, $first['captain']['purseMinor']);
        self::assertSame(['olive-oil' => 40], $first['captain']['hold']);
        self::assertSame(2400, $first['captain']['ship']['holdMassKg']);
        self::assertSame(40, $first['captain']['guide']['oilUnits']);
        $ledger = $this->rows('ledger_entry');

        $this->trade('velastra', 'buy', 'olive-oil', 40, 7200, $key);
        self::assertResponseIsSuccessful();
        self::assertTrue($this->json()['replayed']);
        self::assertSame($receipt, $this->json()['receipt'], 'A replay returns the stored receipt.');
        self::assertSame($first['captain'], $this->json()['captain'], 'and applies nothing again.');
        self::assertSame($ledger, $this->rows('ledger_entry'));

        $this->trade('velastra', 'buy', 'olive-oil', 41, null, $key);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('idempotency_conflict', $this->errorCode());
        self::assertSame(22800, $this->json()['captain']['purseMinor']);

        $this->trade('torre-grigia', 'sell', 'olive-oil', 40);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('wrong_port', $this->errorCode());

        $this->sailTo('torre-grigia');
        $this->trade('torre-grigia', 'sell', 'olive-oil', 40, 10600);
        self::assertResponseIsSuccessful();
        $captain = $this->json()['captain'];
        self::assertSame(33400, $captain['purseMinor']);
        self::assertSame([], $captain['hold']);
        self::assertSame(3400, $captain['guide']['profitMinor'], 'The guide records the first delivery margin.');

        $this->client->request('GET', '/api/v1/economy/receipts');
        self::assertResponseIsSuccessful();
        $receipts = $this->json()['receipts'];
        self::assertSame(['trade', 'trade', 'create'], array_column($receipts, 'command'));
        self::assertSame('sell', $receipts[0]['response']['side']);
        self::assertNull($this->json()['next']);
        $this->client->request('GET', '/api/v1/economy/receipts?limit=2');
        self::assertSame($receipts[1]['id'], $this->json()['next']);
        $this->client->request('GET', '/api/v1/economy/receipts?before='.$receipts[1]['id']);
        self::assertSame(['create'], array_column($this->json()['receipts'], 'command'));
    }

    public function testTradeRefusalsWriteNothing(): void
    {
        $this->signInWithCaptain('Anne Bonny');
        $this->sailTo('velastra');
        $receipts = $this->rows('action_receipt');
        foreach ([
            ['buy', 'olive-oil', 200, null, 'insufficient_funds'],
            ['sell', 'olive-oil', 1, null, 'not_enough_cargo'],
            ['buy', 'olive-oil', 10, 1799, 'price_changed'],
        ] as [$side, $commodity, $quantity, $limit, $code]) {
            $this->trade('velastra', $side, $commodity, $quantity, $limit);
            self::assertResponseStatusCodeSame(409, $code);
            self::assertSame($code, $this->errorCode());
            self::assertArrayHasKey('captain', $this->json());
        }
        $this->trade('velastra', 'buy', 'olive-oil', 10);
        $this->trade('velastra', 'sell', 'olive-oil', 10, 1601);
        self::assertSame('price_changed', $this->errorCode(), 'A sale below the minimum proceeds is refused.');
        $this->trade('velastra', 'buy', 'pearls', 1);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_commodity', $this->errorCode());
        $this->trade('atlantis', 'buy', 'olive-oil', 1);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_settlement', $this->errorCode());

        $this->grant(1_000_000);
        $this->trade('velastra', 'buy', 'olive-oil', 2000);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('hold_full', $this->errorCode(), '10 jars aboard leave room for 1990.');
        self::assertSame($receipts + 1, $this->rows('action_receipt'));
    }

    public function testTransfersConserveCargo(): void
    {
        $this->signInWithCaptain('Mary Read');
        $this->transfer('deposit', 'olive-oil', 1);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_docked', $this->errorCode());
        $this->grant(1_000_000);
        $this->sailTo('velastra');
        $this->trade('velastra', 'buy', 'olive-oil', 1153);
        self::assertResponseIsSuccessful();
        $purse = $this->json()['captain']['purseMinor'];

        $this->transfer('deposit', 'olive-oil', 1153);
        self::assertSame('entrepot_full', $this->errorCode(), '18 slots of 64 jars hold 1152.');
        $this->transfer('withdraw', 'olive-oil', 1);
        self::assertSame('not_enough_cargo', $this->errorCode());
        $this->transfer('deposit', 'olive-oil', 1000);
        self::assertResponseIsSuccessful();
        $body = $this->json();
        self::assertSame(['transfer', 'deposit', 153, 1000], [$body['receipt']['kind'], $body['receipt']['direction'], $body['receipt']['heldAfter'], $body['receipt']['storedAfter']]);
        self::assertSame(['olive-oil' => 1000], $body['captain']['entrepot']);
        self::assertSame($purse, $body['captain']['purseMinor'], 'No silver moves.');

        $this->trade('velastra', 'buy', 'olive-oil', 1847);
        self::assertResponseIsSuccessful('The hold is full again: 2000 jars.');
        $this->transfer('withdraw', 'olive-oil', 1);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('hold_full', $this->errorCode());
        $this->transfer('deposit', 'olive-oil', 100);
        $this->transfer('withdraw', 'olive-oil', 50);
        self::assertResponseIsSuccessful();
        self::assertSame(['olive-oil' => 1050], $this->json()['captain']['entrepot']);

        $sums = $this->db()->fetchAllKeyValue(
            "SELECT r.id, SUM(l.delta) FROM action_receipt r JOIN ledger_entry l ON l.receipt_id = r.id WHERE r.command = 'transfer' GROUP BY r.id",
        );
        self::assertCount(3, $sums);
        self::assertSame(['0'], array_values(array_unique(array_map('strval', $sums))), 'Each transfer sums to zero over hold and entrepôt.');
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry l JOIN action_receipt r ON r.id = l.receipt_id WHERE r.command = 'transfer' AND l.account = 'purse'"));
    }

    public function testYardBuyThenFreeSwitchAndRefusals(): void
    {
        $this->signInWithCaptain('Ching Shih');
        $this->order('sweeps');
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_docked', $this->errorCode());
        $this->sailTo('velastra');
        $this->order('three-mast-trader');
        self::assertSame('insufficient_funds', $this->errorCode());
        $this->order('hero-merchant');
        self::assertSame('already_equipped', $this->errorCode());
        $this->order('galleon');
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_item', $this->errorCode());
        $this->order('sweeps', 5499);
        self::assertSame('price_changed', $this->errorCode());

        $this->order('sweeps', 5500);
        self::assertResponseIsSuccessful();
        self::assertSame(['yard', 'outfit', true, 5500], [$this->json()['receipt']['kind'], $this->json()['receipt']['itemKind'], $this->json()['receipt']['purchased'], $this->json()['receipt']['pricePaidMinor']]);
        $this->order('sweeps');
        self::assertSame('already_equipped', $this->errorCode());

        $this->grant(200_000);
        $this->order('lateen-coaster');
        self::assertResponseIsSuccessful();
        $captain = $this->json()['captain'];
        self::assertSame(['lateen-coaster', ['hero-merchant', 'lateen-coaster', 'sweeps'], 17000], [$captain['ship']['activeHull'], $captain['ship']['owned'], $captain['ship']['capacityKg']]);
        self::assertSame(30000 - 5500 + 200_000 - 35000, $captain['purseMinor']);

        $ledger = $this->rows('ledger_entry');
        $this->order('hero-merchant', 0);
        self::assertResponseIsSuccessful();
        self::assertSame([false, 0, 'hero-merchant'], [$this->json()['receipt']['purchased'], $this->json()['receipt']['pricePaidMinor'], $this->json()['captain']['ship']['activeHull']]);
        self::assertSame(189_500, $this->json()['captain']['purseMinor'], 'Switching to an owned hull is free.');
        self::assertSame($ledger, $this->rows('ledger_entry'), 'A switch writes a receipt and no ledger row.');

        $this->trade('velastra', 'buy', 'olive-oil', 300);
        self::assertResponseIsSuccessful();
        $this->order('lateen-coaster');
        self::assertResponseStatusCodeSame(409);
        self::assertSame('cargo_too_heavy', $this->errorCode(), '18 000 kg of oil do not fit a 17 000 kg hold.');
        self::assertSame('hero-merchant', $this->json()['captain']['ship']['activeHull']);
    }

    public function testRulesVersionMismatchIsRefused(): void
    {
        $this->signInWithCaptain('Edward Teach');
        $this->sailTo('velastra');
        $this->postJson('/api/v1/economy/trades', $this->tradeBody('velastra', 'buy', 'olive-oil', 1), ['HTTP_X_RULES_VERSION' => 'abcdefabcdef']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('rules_changed', $this->errorCode());
        $this->postJson('/api/v1/economy/trades', $this->tradeBody('velastra', 'buy', 'olive-oil', 1), ['HTTP_X_RULES_VERSION' => $this->catalog()->rulesVersion()]);
        self::assertResponseIsSuccessful();
    }

    /** @return iterable<string, array{string, string}> */
    public static function badTradeBodies(): iterable
    {
        $base = '"settlementId":"velastra","side":"buy","commodityId":"olive-oil"';
        $key = '"commandId":"0f8fad5b-d9cb-469f-a165-70867728950e"';
        foreach (['0', '-1', '10001', '1.5', '5.0', '"5"', '1e3', 'null', 'true', '[]', '{}', '9223372036854775808'] as $q) {
            yield 'quantity '.$q => ['{'.$key.','.$base.',"quantity":'.$q.'}', 'quantity'];
        }
        foreach (['"../x"', '"'.str_repeat('a', 500).'"', '""', '123', '"Olive-Oil"', 'null'] as $id) {
            yield 'commodity '.substr($id, 0, 12) => ['{'.$key.',"settlementId":"velastra","side":"buy","commodityId":'.$id.',"quantity":1}', 'commodityId'];
        }
        foreach (['"short"', '"has a space in it 12345"', '"'.str_repeat('k', 65).'"', '123', 'null', '"0f8fad5b/d9cb/469f/a165/70867728950e"'] as $k) {
            yield 'key '.substr($k, 0, 12) => ['{"commandId":'.$k.','.$base.',"quantity":1}', 'commandId'];
        }
        yield 'side' => ['{'.$key.',"settlementId":"velastra","side":"steal","commodityId":"olive-oil","quantity":1}', 'side'];
        yield 'negative limit' => ['{'.$key.','.$base.',"quantity":1,"limitTotalMinor":-1}', 'limitTotalMinor'];
        yield 'float limit' => ['{'.$key.','.$base.',"quantity":1,"limitTotalMinor":180.0}', 'limitTotalMinor'];
        yield 'forged price' => ['{'.$key.','.$base.',"quantity":1,"unitPriceMinor":1}', 'unitPriceMinor'];
        yield 'forged purse' => ['{'.$key.','.$base.',"quantity":1,"purseMinor":99999999}', 'purseMinor'];
        yield 'other captain' => ['{'.$key.','.$base.',"quantity":1,"captainId":1}', 'captainId'];
    }

    #[DataProvider('badTradeBodies')]
    public function testTradeInputIsValidatedBeforeAnyLock(string $raw, string $field): void
    {
        $this->signInWithCaptain('Henry Every');
        $this->sailTo('velastra');
        $before = $this->rows('action_receipt');
        $this->client->request('POST', '/api/v1/economy/trades', server: ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], content: $raw);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('invalid_input', $this->errorCode());
        self::assertArrayHasKey($field, $this->json()['error']['fields']);
        self::assertStringNotContainsString('Exception', (string) $this->client->getResponse()->getContent());
        self::assertSame($before, $this->rows('action_receipt'));
    }

    public function testTransferAndOrderInputErrors(): void
    {
        $this->signInWithCaptain('Calico Jack');
        foreach ([
            ['/api/v1/economy/transfers', ['commandId' => $this->key(), 'direction' => 'sideways', 'commodityId' => 'salt', 'quantity' => 1], 'direction'],
            ['/api/v1/economy/transfers', ['commandId' => $this->key(), 'direction' => 'deposit', 'commodityId' => 'salt', 'quantity' => 0], 'quantity'],
            ['/api/v1/economy/transfers', ['commandId' => $this->key(), 'direction' => 'deposit', 'commodityId' => 'salt', 'quantity' => 1, 'settlementId' => 'velastra'], 'settlementId'],
            ['/api/v1/economy/shipyard/orders', ['commandId' => $this->key(), 'itemId' => '../x'], 'itemId'],
            ['/api/v1/economy/shipyard/orders', ['commandId' => 'nope', 'itemId' => 'sweeps'], 'commandId'],
            ['/api/v1/economy/shipyard/orders', ['commandId' => $this->key(), 'itemId' => 'sweeps', 'limitPriceMinor' => '5500'], 'limitPriceMinor'],
        ] as [$uri, $body, $field]) {
            $this->postJson($uri, $body);
            self::assertResponseStatusCodeSame(422, $uri.' '.$field);
            self::assertArrayHasKey($field, $this->json()['error']['fields']);
        }
        $this->transfer('deposit', 'pearls', 1);
        self::assertSame('unknown_commodity', $this->errorCode());
        foreach (['/api/v1/economy/trades', '/api/v1/economy/transfers', '/api/v1/economy/shipyard/orders'] as $uri) {
            $this->client->request('GET', $uri);
            self::assertResponseStatusCodeSame(405, $uri);
        }
        foreach (['?limit=0', '?limit=51', '?limit=x', '?before=-1', '?before=abc'] as $query) {
            $this->client->request('GET', '/api/v1/economy/receipts'.$query);
            self::assertResponseStatusCodeSame(422, $query);
        }
    }

    public function testCommandsNeedASessionAndACaptain(): void
    {
        $this->postJson('/api/v1/economy/trades', $this->tradeBody('velastra', 'buy', 'olive-oil', 1));
        self::assertResponseStatusCodeSame(401);
        $this->client->request('GET', '/api/v1/economy/receipts');
        self::assertResponseStatusCodeSame(401);

        $this->client->loginUser($this->user('Stede Bonnet'));
        $this->postJson('/api/v1/economy/trades', $this->tradeBody('velastra', 'buy', 'olive-oil', 1));
        self::assertResponseStatusCodeSame(404);
        self::assertSame('captain_missing', $this->errorCode());
        $this->client->request('GET', '/api/v1/economy/receipts');
        self::assertResponseStatusCodeSame(404);
        self::assertSame(0, $this->rows('captain'));
    }

    public function testKeysAndReceiptsBelongToTheirOwnCaptain(): void
    {
        $key = $this->key();
        $this->signInWithCaptain('Thomas Tew');
        $this->sailTo('velastra');
        $this->trade('velastra', 'buy', 'olive-oil', 5, null, $key);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', '/api/v1/economy/receipts');
        $theirs = array_column($this->json()['receipts'], 'id');
        self::assertNotEmpty($theirs);

        $this->signInWithCaptain('Olivier Levasseur');
        $this->sailTo('velastra');
        $this->trade('velastra', 'buy', 'olive-oil', 7, null, $key);
        self::assertResponseIsSuccessful();
        self::assertFalse($this->json()['replayed'], 'Command ids are scoped to one captain.');
        self::assertSame(['olive-oil' => 7], $this->json()['captain']['hold']);
        $this->client->request('GET', '/api/v1/economy/receipts?before='.(max([0, ...$theirs]) + 1000).'&userId=1&captainId=1');
        $mine = array_column($this->json()['receipts'], 'id');
        self::assertCount(2, $mine);
        self::assertSame([], array_intersect($theirs, $mine), 'Another player\'s receipts never appear.');
    }

    public function testRateLimitedCommandWritesNothing(): void
    {
        $user = $this->signInWithCaptain('Bartholomew Roberts');
        $this->sailTo('velastra');
        $revision = (int) $this->db()->fetchOne('SELECT revision FROM captain');
        $receipts = $this->rows('action_receipt');
        // The array cache is reset when a kernel handles its next request: spend the budget in a
        // fresh kernel before its first request.
        self::ensureKernelShutdown();
        $this->client = static::createClient();
        $this->client->loginUser($user);
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        for ($i = 0; $i < 20; ++$i) {
            $limits->economyCommand((int) $user->getId());
        }
        $this->trade('velastra', 'buy', 'olive-oil', 1);
        self::assertResponseStatusCodeSame(429);
        self::assertSame('rate_limited', $this->errorCode());
        self::assertTrue($this->client->getResponse()->headers->has('Retry-After'));
        self::assertSame($receipts, $this->rows('action_receipt'));
        self::assertSame($revision, (int) $this->db()->fetchOne('SELECT revision FROM captain'));
    }

    public function testScriptedSequenceKeepsEveryInvariant(): void
    {
        $this->signInWithCaptain('Jean Lafitte');
        $this->sailTo('velastra');
        $this->trade('velastra', 'buy', 'olive-oil', 100);
        $this->trade('velastra', 'buy', 'salt', 10);
        $this->transfer('deposit', 'olive-oil', 30);
        $this->order('cannons');
        $this->sailTo('torre-grigia');
        $this->trade('torre-grigia', 'sell', 'olive-oil', 70);
        $this->trade('torre-grigia', 'buy', 'salt', 20);
        $this->sailTo('velastra');
        $this->trade('velastra', 'sell', 'salt', 30);
        $this->transfer('withdraw', 'olive-oil', 30);
        $this->trade('velastra', 'sell', 'olive-oil', 30);
        self::assertResponseIsSuccessful();
        $captain = $this->json()['captain'];
        self::assertSame([], $captain['hold']);
        self::assertSame([], $captain['entrepot']);
        $expected = 30000 - 100 * 180 - 10 * 240 - 4000 + 70 * 265 - 20 * 120 + 30 * 210 + 30 * 160;
        self::assertSame($expected, $captain['purseMinor']);
        self::assertSame($expected, (int) $this->db()->fetchOne("SELECT SUM(delta) FROM ledger_entry WHERE account = 'purse'"));

        /** @var LedgerAudit $audit */
        $audit = static::getContainer()->get(LedgerAudit::class);
        self::assertSame([], $audit->checkAll());
    }

    private function signInWithCaptain(string $name): User
    {
        $user = $this->user($name);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/captain', ['look' => Captains::LOOK]);
        self::assertResponseIsSuccessful();

        return $user;
    }

    /** Raises the latest captain's starting grant in place, shifting every later purse balance with it. */
    private function grant(int $extraMinor): void
    {
        $id = (int) $this->db()->fetchOne('SELECT id FROM captain ORDER BY id DESC LIMIT 1');
        $this->db()->executeStatement('UPDATE captain SET purse_minor = purse_minor + ? WHERE id = ?', [$extraMinor, $id]);
        $this->db()->executeStatement("UPDATE ledger_entry SET balance_after = balance_after + ? WHERE captain_id = ? AND account = 'purse'", [$extraMinor, $id]);
        $this->db()->executeStatement("UPDATE ledger_entry SET delta = delta + ? WHERE captain_id = ? AND counterparty = 'grant:start'", [$extraMinor, $id]);
    }

    private function sailTo(string $settlementId): void
    {
        $this->postJson('/api/v1/captain/berth', ['action' => 'undock']);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(self::PASSAGE_S);
        $this->postJson('/api/v1/captain/berth', ['action' => 'dock', 'settlementId' => $settlementId]);
        self::assertResponseIsSuccessful();
    }

    /** @return array<string, mixed> */
    private function tradeBody(string $settlementId, string $side, string $commodityId, int $quantity, ?int $limit = null, ?string $key = null): array
    {
        $body = ['commandId' => $key ?? $this->key(), 'settlementId' => $settlementId, 'side' => $side, 'commodityId' => $commodityId, 'quantity' => $quantity];

        return null === $limit ? $body : $body + ['limitTotalMinor' => $limit];
    }

    private function trade(string $settlementId, string $side, string $commodityId, int $quantity, ?int $limit = null, ?string $key = null): void
    {
        $this->postJson('/api/v1/economy/trades', $this->tradeBody($settlementId, $side, $commodityId, $quantity, $limit, $key));
    }

    private function transfer(string $direction, string $commodityId, int $quantity): void
    {
        $this->postJson('/api/v1/economy/transfers', ['commandId' => $this->key(), 'direction' => $direction, 'commodityId' => $commodityId, 'quantity' => $quantity]);
    }

    private function order(string $itemId, ?int $limit = null): void
    {
        $body = ['commandId' => $this->key(), 'itemId' => $itemId];
        $this->postJson('/api/v1/economy/shipyard/orders', null === $limit ? $body : $body + ['limitPriceMinor' => $limit]);
    }

    private function key(): string
    {
        return \sprintf('test-command-%08d-%s', ++$this->keys, bin2hex(random_bytes(4)));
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
