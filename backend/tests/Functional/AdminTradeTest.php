<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Admin\FleetOrders;
use App\Audit\AuditType;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\Movement\Pose;
use App\Movement\Shipping;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class AdminTradeTest extends WebCase
{
    use ClockSensitiveTrait;

    public function testAdminOnlyAndCsrf(): void
    {
        $this->client->loginUser($this->user('Regular sailor'));
        foreach (['/admin/fleet', '/admin/fleet/positions.json?lane=0', '/admin/fleet/routes.json', '/admin/fleet/register', '/admin/fleet/ship', '/admin/markets'] as $url) {
            $this->client->request('GET', $url);
            self::assertResponseStatusCodeSame(403);
        }
        $this->client->loginUser($this->user('Port keeper', admin: true));
        foreach (['/admin/fleet/ship', '/admin/markets/gn-3164603/grain'] as $url) {
            $this->client->request('POST', $url);
            self::assertResponseStatusCodeSame(403);
        }
    }

    public function testReassignedPirateStaysOnPatrolAndCannotTrade(): void
    {
        $this->client->loginUser($this->user('Patrol keeper', admin: true));
        $page = $this->client->request('GET', '/admin/fleet/ship?id=29335');
        self::assertSelectorNotExists('input[name=trades]');
        $form = $page->selectButton('Save changes')->form(['lane' => '1', 'name' => 'The Last Ransom']);
        $this->client->request('POST', '/admin/fleet/ship', [...$form->getPhpValues(), 'trades' => '1']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM merchant_assignment'));
        $this->client->submit($form);
        $this->client->request('GET', '/admin/fleet/positions.json?npc=29335');
        $ship = $this->json()['ships'][0];
        self::assertSame(1, $this->json()['route']);
        self::assertSame('The Last Ransom', $ship['name']);
        self::assertSame('Pirates', $ship['faction']);
        self::assertSame('Raider', $ship['role']);
        self::assertSame('On patrol', $ship['destination']);
        self::assertFalse($ship['trades']);
    }

    public function testGeneratedMerchantMovesAndKeepsIdentityAcrossChanges(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00.315 UTC');
        $this->client->loginUser($this->user('Fleet keeper', admin: true));
        $this->client->request('GET', '/admin/fleet?lane=0');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('table', 'Salt Finch of Durrës');
        $this->client->request('GET', '/admin/fleet?q='.rawurlencode('salt finch of durrës'));
        self::assertSelectorTextContains('.panel', 'Salt Finch of Durrës');
        $url = '/admin/fleet/positions.json?npc=1';
        $this->client->request('GET', $url);
        $before = $this->json()['ships'][0];
        $this->client->request('GET', '/admin/fleet/ship?id=1');
        $this->client->submitForm('Save changes', ['name' => 'Sea Lark', 'hull' => 'three-mast-trader']);
        self::assertResponseRedirects('/admin/fleet?lane=0');
        $this->client->request('GET', $url);
        $ships = $this->json()['ships'];
        self::assertCount(self::getContainer()->get(Shipping::class)->catalogue()[0]['count'], $ships);
        self::assertSame($before['x'], $ships[0]['x']);
        self::assertSame('Sea Lark', $ships[0]['name']);
        $this->client->request('GET', '/admin/fleet?q='.rawurlencode('Salt Finch of Durrës'));
        self::assertSelectorTextNotContains('.panel', 'Salt Finch of Durrës · #1');
        $clock->sleep(60);
        $this->client->request('GET', $url);
        $at = $this->json()['ships'][0];
        self::assertNotEquals($before['x'], $at['x']);
        $shipping = self::getContainer()->get(Shipping::class);
        $plans = $shipping->nearby(new Pose($at['x'], $at['z'], 0, 0), (int) $clock->now()->format('Uv'));
        self::assertSame(['id' => 1, 'name' => 'Sea Lark', 'hullId' => 'three-mast-trader'], $plans[0]['npc'] ?? null);
        $this->client->request('GET', '/admin/fleet/ship?id=1');
        $this->client->submitForm('Save changes', ['lane' => '1']);
        self::assertResponseRedirects('/admin/fleet?lane=1');
        $this->client->request('GET', '/admin/fleet/positions.json?lane=0');
        self::assertCount(\count($ships) - 1, $this->json()['ships']);
        $this->client->request('GET', $url);
        self::assertSame(1, $this->json()['route']);
        self::assertSame(1, $this->json()['ships'][0]['id']);
        $this->client->request('GET', '/admin/fleet/ship?id=1');
        $this->client->submitForm('Confirm deletion');
        $this->client->request('GET', $url);
        self::assertTrue($this->json()['removed']);
        $this->client->request('GET', '/admin/fleet/positions.json?lane=0');
        self::assertCount(\count($ships) - 1, $this->json()['ships']);
        self::assertSame(3, count(array_keys($this->auditTypes(), AuditType::ADMIN_FLEET, true)));
    }

    public function testNewShipOrderIsSingleUseAndPastCallsSurviveRemoval(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $now = (int) $clock->now()->format('Uv');
        $this->client->loginUser($this->user('Sea keeper', admin: true));
        $page = $this->client->request('GET', '/admin/fleet/ship?lane=0');
        $form = $page->selectButton('Create NPC')->form(['name' => 'New Dawn']);
        $shipping = self::getContainer()->get(Shipping::class);
        $lane = $shipping->catalogue()[0];
        $traders = static fn (): array => array_column(array_filter($shipping->streams([$lane['a']], $now)[$lane['a']][$lane['outbound']], static fn (array $s): bool => 0 === $s[1]), null, 0);
        $baseline = $traders();
        $this->client->submit($form);
        self::assertResponseRedirects('/admin/fleet?lane=0');
        $this->client->submit($form);
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM merchant_assignment'));
        $clock->sleep(30);
        $this->client->request('GET', '/admin/fleet/positions.json?lane=0');
        $new = $this->json()['ships'][0];
        self::assertSame('New Dawn', $new['name']);
        $this->client->request('GET', '/admin/fleet?q=New%20Dawn');
        self::assertSelectorTextContains('.panel', 'New Dawn');
        $this->client->request('GET', '/admin/fleet?q=1');
        self::assertSelectorTextContains('.panel', 'Salt Finch of Durrës');
        $this->client->request('GET', '/admin/fleet/ship?id='.$new['id']);
        $this->client->submitForm('Confirm deletion');
        // The new ship's assignment stays on the timetable for the half-minute it sailed, so its calls
        // in that time still count; the original slot 1 retires from the same moment.
        $actual = $traders();
        self::assertCount(\count($baseline) + 1, $actual);
        $added = array_values(array_diff_key($actual, $baseline))[0];
        self::assertSame($now, $added[5]);
        self::assertSame($now + 30000, $added[6]);
    }

    public function testAnAssignedShipBeyondTheNewComplementStillCountsOnce(): void
    {
        $orders = self::getContainer()->get(FleetOrders::class);
        $before = $orders->counts();
        // The original Durrës roster ran through slot 127.
        $this->db()->insert('merchant_assignment', ['npc_id' => 128, 'revision' => 1, 'original_route' => 0, 'route_id' => 1, 'name' => 'Sea Lark', 'hull_id' => 'hero-merchant', 'phase_ms' => 0, 'since_ms' => 0, 'trades' => 0]);
        ++$before[1];
        self::assertSame($before, $orders->counts());
        self::assertSame('Sea Lark', $orders->find(128)['name'] ?? null);
        self::assertCount($before[1], $orders->roster(1, 1797163200000));
    }

    public function testFleetChartCountsShipsPerRouteAndRegisterListsChanges(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Chart keeper', admin: true));
        $this->client->request('GET', '/admin/fleet');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('#fleet-route', 'Select a route');
        self::assertSelectorNotExists('#fleet-ships');
        $this->client->request('GET', '/admin/fleet?lane=99999');
        self::assertResponseStatusCodeSame(404);

        $catalogue = self::getContainer()->get(Shipping::class)->catalogue();
        $this->client->request('GET', '/admin/fleet/routes.json');
        $routes = $this->json()['routes'];
        self::assertCount(\count($catalogue), $routes);
        self::assertSame(array_column($catalogue, 'count'), array_column($routes, 'ships'));
        self::assertSame(['id' => 0, 'from' => $catalogue[0]['from'], 'to' => $catalogue[0]['to']], array_intersect_key($routes[0], array_flip(['id', 'from', 'to'])));
        self::assertCount(2, $routes[0]['line'][0]);
        $etag = (string) $this->client->getResponse()->getEtag();
        $this->client->request('GET', '/admin/fleet/routes.json', server: ['HTTP_IF_NONE_MATCH' => $etag]);
        self::assertResponseStatusCodeSame(304);

        // Move ship 1 from route 0 to route 1, add a ship on route 2 and remove ship 2 from route 0.
        $this->client->request('GET', '/admin/fleet/ship?id=1');
        $this->client->submitForm('Save changes', ['lane' => '1']);
        $clock->sleep(1);
        $page = $this->client->request('GET', '/admin/fleet/ship?lane=2');
        $this->client->submit($page->selectButton('Create NPC')->form(['name' => 'Morning Star']));
        $clock->sleep(1);
        $this->client->request('GET', '/admin/fleet/ship?id=2');
        $this->client->submitForm('Confirm deletion');

        $this->client->request('GET', '/admin/fleet/routes.json', server: ['HTTP_IF_NONE_MATCH' => $etag]);
        self::assertResponseIsSuccessful();
        $ships = array_column($this->json()['routes'], 'ships');
        self::assertSame([$catalogue[0]['count'] - 2, $catalogue[1]['count'] + 1, $catalogue[2]['count'] + 1], \array_slice($ships, 0, 3));
        self::assertSame(array_sum(array_column($catalogue, 'count')), array_sum($ships));
        $this->client->request('GET', '/admin/fleet/positions.json?lane=1');
        self::assertCount($catalogue[1]['count'] + 1, $this->json()['ships']);
        self::assertArrayHasKey('trades', $this->json()['ships'][0]);

        // A ship number selects its current route and row.
        $this->client->request('GET', '/admin/fleet?npc=1');
        self::assertSelectorExists('#fleet-root[data-lane="1"][data-npc="1"]');
        self::assertSelectorExists('#fleet-ships tr[data-ship="1"][aria-selected=true]');
        $this->client->request('GET', '/admin/fleet?npc=2');
        self::assertSelectorTextContains('[role=alert]', 'No active ship has the number #2');

        $page = $this->client->request('GET', '/admin/fleet/register');
        self::assertResponseIsSuccessful();
        self::assertCount(3, $page->filter('tbody tr'));
        self::assertSame(['Removed', 'Added at sea', 'Edited at sea'], $page->filter('tbody tr td:nth-of-type(4)')->each(static fn ($td) => trim(explode(' rev.', $td->text())[0])));
        self::assertCount(1, $this->client->request('GET', '/admin/fleet/register?status=removed')->filter('tbody tr'));
        self::assertCount(2, $this->client->request('GET', '/admin/fleet/register?status=active')->filter('tbody tr'));
        $this->client->request('GET', '/admin/fleet/register?status=active&page=7');
        self::assertResponseRedirects('/admin/fleet/register?status=active&page=1');
    }

    public function testRegisterPagesFiftyShipsAtATime(): void
    {
        $this->client->loginUser($this->user('Register keeper', admin: true));
        for ($i = 0; $i < 51; ++$i) {
            $this->db()->insert('merchant_assignment', ['npc_id' => 1000000 + $i, 'revision' => 1, 'route_id' => 0, 'name' => "Gull $i", 'hull_id' => 'lateen-coaster', 'trades' => 0, 'phase_ms' => 0, 'since_ms' => 1000 * $i]);
        }
        $page = $this->client->request('GET', '/admin/fleet/register');
        self::assertCount(50, $page->filter('tbody tr'));
        self::assertSelectorTextContains('h2', '51 ships · page 1 of 2');
        self::assertSelectorTextContains('tbody tr', 'Gull 50');
        $page = $this->client->request('GET', '/admin/fleet/register?page=2');
        self::assertCount(1, $page->filter('tbody tr'));
        self::assertSelectorTextContains('tbody tr', 'Gull 0');
        self::assertSelectorTextContains('.pager', 'Newer changes');
    }

    public function testMarketAdjustmentsPriceRealTradesAndRefuseStaleForms(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Market keeper', admin: true));
        $page = $this->client->request('GET', '/admin/markets');
        self::assertResponseIsSuccessful();
        self::assertCount(1005, $page->filter('#port option'));
        $form = $page->selectButton('Save grain')->form(['price' => '300', 'stock' => '50', 'target' => '50', 'recovery' => '2']);
        $this->client->submit($form);
        self::assertResponseRedirects('/admin/markets?port=gn-3164603');
        $this->client->submit($form);
        $this->client->followRedirect();
        self::assertSelectorTextContains('[role=alert]', 'market changed');
        $api = '/api/v1/markets/gn-3164603';
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', $api);
        self::assertSame(300, $this->json()['board']['lines']['grain']['value']);
        self::assertSame(50, $this->json()['board']['stock']['grain']);
        $this->client->request('GET', '/api/v1/markets/gn-3181402');
        self::assertSame([], $this->json()['board']['stock']);
        $market = static::getContainer()->get(PortMarket::class);
        $burano = $market->listings('gn-3181402', 4)['grain'];
        self::assertSame(static::getContainer()->get(MarketRules::class)->unit($burano['line'], $burano['stock'], true), $this->json()['board']['quotes']['grain']['buy']);
        $order = ['commodity' => 'grain', 'side' => 'buy', 'units' => 1, 'maxTotal' => 186, 'epoch' => 1, 'commandId' => 'order-venice-policy-001'];
        $this->postJson($api, $order);
        self::assertSame('price_changed', $this->errorCode());
        // The refusal carries the new quote and the limit to send with it.
        $quote = $this->json()['error'];
        self::assertGreaterThan(300, $quote['total']);
        self::assertSame($quote['total'] + intdiv($quote['total'] * 2, 100), $quote['maxTotal']);
        $this->postJson($api, [...$order, 'maxTotal' => $quote['total']]);
        self::assertResponseIsSuccessful();
        self::assertSame(49, $this->json()['board']['stock']['grain']);
        $this->client->request('GET', '/admin/markets');
        $this->client->submitForm('Save grain', ['stock' => '101']);
        $this->client->followRedirect();
        self::assertSelectorTextContains('[role=alert]', 'cannot exceed');
        $this->client->submitForm('Restore defaults');
        $this->client->request('GET', $api);
        self::assertSame(624 + $market->listings('gn-3164603', 1)['grain']['merchant'], $this->json()['board']['stock']['grain']);
        self::assertSame(2, count(array_keys($this->auditTypes(), AuditType::ADMIN_MARKET, true)));
    }
}
