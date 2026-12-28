<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Market\MarketRules;

final class InventoryTest extends WebCase
{
    private const PATH = '/api/v1/captain/inventory';

    public function testReadingTheHoldNeverCommissionsACaptain(): void
    {
        $this->client->request('GET', self::PATH);
        self::assertResponseStatusCodeSame(401);

        $owner = $this->user('Adriana');
        $this->client->loginUser($owner);
        $grant = static::getContainer()->get(MarketRules::class)->grant();
        $this->client->request('GET', self::PATH);
        self::assertResponseIsSuccessful();
        self::assertSame($grant, $this->json()['purse']);
        self::assertSame([], $this->json()['hold']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$owner->getId()]));
    }

    public function testTheHoldAndCostFollowTheTabWithoutExposingTheStoreOrPayingAGrant(): void
    {
        $owner = $this->user('Adriana');
        $this->client->loginUser($owner);
        $grant = static::getContainer()->get(MarketRules::class)->grant();
        $roster = static::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($owner, 'First Hold', 'gn-3164603');
        $this->fundBank($owner);
        $second = $roster->commission($owner, 'Second Hold', 'gn-3164603');
        $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first];
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'], $pin);
        self::assertResponseIsSuccessful();
        $total = $this->quoteNow('gn-3164603', 'grain', 5);
        $order = ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => $total, 'epoch' => 1, 'commandId' => 'inventory-grain-order'];
        $this->postJson('/api/v1/markets/gn-3164603', $order, $pin);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/markets/gn-3164603', [...array_diff_key($order, ['maxTotal' => 0]), 'units' => 2, 'side' => 'store', 'commandId' => 'inventory-grain-store'], $pin);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', self::PATH);
        self::assertResponseIsSuccessful();
        self::assertSame([], $this->json()['hold']);
        self::assertSame($grant, $this->json()['purse']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT revision FROM captain WHERE id = ?', [$second]));

        $this->client->request('GET', self::PATH, server: $pin);
        self::assertResponseIsSuccessful();
        self::assertTrue($this->client->getResponse()->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['grain' => 3], $this->json()['hold']);
        self::assertSame($grant - $total, $this->json()['purse']);
        // Storing two of the five sacks moved their share of the cost.
        self::assertSame(['hold' => ['grain' => $total - intdiv($total * 2, 5)]], $this->json()['cost']);
        self::assertArrayNotHasKey('entrepot', $this->json());
        self::assertArrayNotHasKey('stock', $this->json());

        $this->postJson('/api/v1/markets/gn-3164603', [...array_diff_key($order, ['maxTotal' => 0]), 'units' => 3, 'side' => 'store', 'commandId' => 'inventory-empty-hold'], $pin);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', self::PATH, server: $pin);
        self::assertSame([], $this->json()['hold']);
        self::assertSame(['hold' => []], $this->json()['cost']);
        self::assertSame($grant - $total, $this->json()['purse']);

        $this->client->loginUser($this->user('Another Account'));
        $this->client->request('GET', self::PATH, server: $pin);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('captain_unknown', $this->errorCode());
    }
}
