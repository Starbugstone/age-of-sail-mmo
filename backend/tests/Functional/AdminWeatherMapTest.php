<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Weather\WeatherRefresher;
use App\Weather\WeatherRegions;

final class AdminWeatherMapTest extends WebCase
{
    public function testThePageAndFeedsRequireAnAdministrator(): void
    {
        $this->client->loginUser($this->user('Regular sailor'));
        foreach (['', '/points.json', '/coast.json'] as $path) {
            $this->client->request('GET', '/admin/weather'.$path);
            self::assertResponseStatusCodeSame(403);
        }
    }

    public function testMapBeforeAndAfterPublication(): void
    {
        $this->client->loginUser($this->user('Forecaster', admin: true));
        $this->client->request('GET', '/admin/weather');
        self::assertResponseIsSuccessful();
        self::assertSelectorExists('canvas#weather-map');
        $this->client->request('GET', '/admin/weather/coast.json');
        self::assertResponseIsSuccessful();
        $this->client->request('GET', '/admin/weather/points.json');
        $points = $this->json()['points'];
        self::assertIsArray($points);
        self::assertSame(['missing'], array_unique(array_column($points, 'state')));

        /** @var WeatherRefresher $refresh */
        $refresh = self::getContainer()->get(WeatherRefresher::class);
        $refresh->refresh(true);
        $this->client->request('GET', '/admin/weather/points.json');
        self::assertResponseIsSuccessful();
        $points = $this->json()['points'];
        self::assertIsArray($points);
        /** @var WeatherRegions $regions */
        $regions = self::getContainer()->get(WeatherRegions::class);
        self::assertCount(\count($regions->catalogue()->regions()), $points);
        $byId = array_column($points, null, 'id');
        self::assertSame('fresh', $byId['port-piraeus']['state']);
        self::assertSame(1, $byId['port-piraeus']['data']['wind_from_deg']);
        self::assertSame('Venice', $byId['port-venice']['name']);
        self::assertSame('storm', $byId['med-36n-22e']['data']['sea_state']);
    }
}
