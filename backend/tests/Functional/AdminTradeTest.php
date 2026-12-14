<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use App\Movement\Pose;
use App\Movement\Shipping;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class AdminTradeTest extends WebCase
{
    use ClockSensitiveTrait;

    public function testAdminOnlyAndCsrf(): void
    {
        $this->client->loginUser($this->user('Regular sailor'));
        foreach (['/admin/fleet', '/admin/fleet/positions.json?lane=0', '/admin/fleet/ship', '/admin/markets'] as $url) {
            $this->client->request('GET', $url);
            self::assertResponseStatusCodeSame(403);
        }
        $this->client->loginUser($this->user('Port keeper', admin: true));
        foreach (['/admin/fleet/ship', '/admin/markets/gn-3164603/grain'] as $url) {
            $this->client->request('POST', $url);
            self::assertResponseStatusCodeSame(403);
        }
    }

    public function testGeneratedMerchantMovesAndKeepsIdentityAcrossChanges(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00.315 UTC');
        $this->client->loginUser($this->user('Fleet keeper', admin: true));
        $this->client->request('GET', '/admin/fleet?lane=0');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('table', 'Salt Finch 1');
        $url = '/admin/fleet/positions.json?npc=1';
        $this->client->request('GET', $url);
        $before = $this->json()['ships'][0];
        $this->client->request('GET', '/admin/fleet/ship?id=1');
        $this->client->submitForm('Save changes', ['name' => 'Sea Lark', 'hull' => 'three-mast-trader']);
        self::assertResponseRedirects('/admin/fleet?lane=0');
        $this->client->request('GET', $url);
        $ships = $this->json()['ships'];
        self::assertCount(128, $ships);
        self::assertSame($before['x'], $ships[0]['x']);
        self::assertSame('Sea Lark', $ships[0]['name']);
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
        self::assertCount(127, $this->json()['ships']);
        $this->client->request('GET', $url);
        self::assertSame(1, $this->json()['route']);
        self::assertSame(1, $this->json()['ships'][0]['id']);
        $this->client->request('GET', '/admin/fleet/ship?id=1');
        $this->client->submitForm('Confirm deletion');
        $this->client->request('GET', $url);
        self::assertTrue($this->json()['removed']);
        $this->client->request('GET', '/admin/fleet/positions.json?lane=0');
        self::assertCount(127, $this->json()['ships']);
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
        $baseline = $shipping->flow($lane['a'], $now, $now + 30000);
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
        self::assertSelectorTextContains('.panel', 'Salt Finch 1');
        $this->client->request('GET', '/admin/fleet/ship?id='.$new['id']);
        $this->client->submitForm('Confirm deletion');
        $actual = self::getContainer()->get(Shipping::class)->flow($lane['a'], $now, $now + 30000);
        self::assertSame($baseline[$lane['outbound']] - 1, $actual[$lane['outbound']]);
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
        $this->client->request('GET', $api);
        self::assertSame(300, $this->json()['board']['lines']['grain']['value']);
        self::assertSame(50, $this->json()['board']['stock']['grain']);
        $this->client->request('GET', '/api/v1/markets/gn-3181402');
        self::assertSame(25, $this->json()['board']['stock']['grain']);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $order = ['commodity' => 'grain', 'side' => 'buy', 'units' => 1, 'total' => 186, 'epoch' => 1, 'commandId' => 'order-venice-policy-001'];
        $this->postJson($api, $order);
        self::assertSame('price_changed', $this->errorCode());
        $this->postJson($api, [...$order, 'total' => 315]);
        self::assertResponseIsSuccessful();
        self::assertSame(49, $this->json()['board']['stock']['grain']);
        $this->client->request('GET', '/admin/markets');
        $this->client->submitForm('Save grain', ['stock' => '101']);
        $this->client->followRedirect();
        self::assertSelectorTextContains('[role=alert]', 'cannot exceed');
        $this->client->submitForm('Restore defaults');
        $this->client->request('GET', $api);
        self::assertSame(624, $this->json()['board']['stock']['grain']);
        self::assertSame(2, count(array_keys($this->auditTypes(), AuditType::ADMIN_MARKET, true)));
    }
}
