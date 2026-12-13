<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Tests\Captains;
use Symfony\Component\Routing\RouterInterface;

/**
 * The island lab's economy and berth endpoints were removed (docs/decisions.md 2026-12-13): they
 * priced trades from the island price book on a client-claimed berth while debiting the same purse
 * as the quay markets. This keeps them from coming back silently: no route, 404 or 405, nothing
 * written, signed in or not.
 */
final class RemovedIslandRoutesTest extends WebCase
{
    private const REMOVED = [
        ['POST', '/api/v1/economy/trades', ['commandId' => 'island-buy-000001', 'settlementId' => 'velastra', 'side' => 'buy', 'commodityId' => 'olive-oil', 'quantity' => 1]],
        ['POST', '/api/v1/economy/transfers', ['commandId' => 'island-store-00001', 'direction' => 'deposit', 'commodityId' => 'olive-oil', 'quantity' => 1]],
        ['POST', '/api/v1/economy/shipyard/orders', ['commandId' => 'island-yard-000001', 'itemId' => 'sweeps']],
        ['GET', '/api/v1/economy/receipts', null],
        ['POST', '/api/v1/captain/berth', ['action' => 'dock', 'settlementId' => 'velastra']],
        ['POST', '/api/v1/captain/berth', ['action' => 'undock']],
    ];

    public function testNoRouteServesTheIslandEconomy(): void
    {
        /** @var RouterInterface $router */
        $router = static::getContainer()->get('router');
        foreach ($router->getRouteCollection() as $name => $route) {
            self::assertStringStartsNotWith('/api/v1/economy', $route->getPath(), $name);
            self::assertStringStartsNotWith('/api/v1/captain/berth', $route->getPath(), $name);
        }
    }

    public function testRemovedRoutesAnswerNotFoundAndWriteNothing(): void
    {
        $this->client->loginUser($this->user('Island Trader'));
        $this->postJson('/api/v1/captain', ['look' => Captains::LOOK]);
        self::assertResponseStatusCodeSame(201);
        $before = $this->snapshot();

        foreach (self::REMOVED as [$method, $path, $body]) {
            if (null === $body) {
                $this->client->request($method, $path);
            } else {
                $this->sendJson($method, $path, $body);
            }
            self::assertContains($this->client->getResponse()->getStatusCode(), [404, 405], $method.' '.$path);
        }
        self::assertSame($before, $this->snapshot(), 'No removed route changed the captain, its receipts or the ledger.');

        $this->client->restart();
        foreach (self::REMOVED as [$method, $path, $body]) {
            $this->client->request($method, $path, server: ['CONTENT_TYPE' => 'application/json'], content: json_encode($body ?? [], \JSON_THROW_ON_ERROR));
            self::assertContains($this->client->getResponse()->getStatusCode(), [404, 405], 'anonymous '.$method.' '.$path);
        }
    }

    /** @return array<string, mixed> */
    private function snapshot(): array
    {
        $db = $this->db();

        return [
            'captain' => $db->fetchAssociative('SELECT purse_minor, revision FROM captain'),
            'cargo' => (int) $db->fetchOne('SELECT COUNT(*) FROM captain_cargo'),
            'items' => (int) $db->fetchOne('SELECT COUNT(*) FROM captain_ship_item'),
            'berth' => (int) $db->fetchOne('SELECT COUNT(*) FROM captain_berth_claim'),
            'receipts' => (int) $db->fetchOne('SELECT COUNT(*) FROM action_receipt'),
            'ledger' => (int) $db->fetchOne('SELECT COUNT(*) FROM ledger_entry'),
        ];
    }
}
