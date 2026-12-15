<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Movement\MovementData;
use App\Movement\MovementWind;
use App\Weather\RegionalWeather;
use App\Weather\WeatherRefresher;

final class MovementWindTest extends WebCase
{
    public function testForecastPlaysTheLabStepsByDefault(): void
    {
        /** @var MovementWind $wind */
        $wind = static::getContainer()->get(MovementWind::class);
        /** @var MovementData $data */
        $data = static::getContainer()->get(MovementData::class);
        $now = 1797163200000;

        self::assertEquals($data->windClock()->at($now), $wind->at('sea:lab-region', 0, -1470, $now));
    }

    public function testRegionalReadsThePublishedWeatherOfTheShipsRegion(): void
    {
        $wind = $this->regional();
        $now = (int) (new \DateTimeImmutable())->format('Uv');

        $fallback = $wind->at('sea:lab-region', 0, -1470, $now);
        self::assertSame(0, $fallback->rev, 'No refresh yet: the fallback preset.');
        self::assertSame(315.0, $fallback->fromDeg);
        self::assertSame(12.0, $fallback->kn);

        /** @var WeatherRefresher $refresher */
        $refresher = static::getContainer()->get(WeatherRefresher::class);
        $refresher->refresh(true);

        $live = $wind->at('sea:lab-region', 0, -1470, (int) (new \DateTimeImmutable())->format('Uv') + 1000);
        self::assertGreaterThan(0, $live->rev);
        self::assertSame(240.0, $live->fromDeg);
        self::assertSame(18.0, $live->kn);
        self::assertSame('breeze', $live->sea);
        self::assertSame(0.4, $live->cloud, 'The observed cloud fraction rides with the wind.');
        self::assertSame(0.0, $live->rainMm);
        self::assertSame(['cloud' => 0.4, 'rain' => 0.0], array_intersect_key($live->toArray(), ['cloud' => 1, 'rain' => 1]));
    }

    public function testTheLabForecastSendsNoSky(): void
    {
        /** @var MovementWind $wind */
        $wind = static::getContainer()->get(MovementWind::class);
        $step = $wind->at('sea:lab-region', 0, -1470, 1797163200000);

        self::assertNull($step->cloud);
        self::assertArrayNotHasKey('cloud', $step->toArray(), 'Without a cloud reading the client keeps its preset sky.');
        self::assertArrayNotHasKey('rain', $step->toArray());
    }

    public function testRejectsAnUnknownSource(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        new MovementWind($this->data(), $this->weather(), 'gusty');
    }

    private function regional(): MovementWind
    {
        return new MovementWind($this->data(), $this->weather(), MovementWind::REGIONAL);
    }

    private function data(): MovementData
    {
        /** @var MovementData $data */
        $data = static::getContainer()->get(MovementData::class);

        return $data;
    }

    private function weather(): RegionalWeather
    {
        /** @var RegionalWeather $weather */
        $weather = static::getContainer()->get(RegionalWeather::class);

        return $weather;
    }
}
