<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use App\Weather\RegionCatalogue;
use App\Weather\WeatherRegions;
use PHPUnit\Framework\TestCase;

final class RegionCatalogueTest extends TestCase
{
    public function testTheSharedCatalogueLoadsAndCoversTheMediterranean(): void
    {
        $catalogue = (new WeatherRegions(\dirname(__DIR__, 4).'/shared/data'))->catalogue();
        $regions = $catalogue->regions();
        $cells = array_filter($regions, static fn ($r) => 'cell' === $r->kind);

        self::assertGreaterThan(90, \count($cells));
        self::assertLessThanOrEqual(900, \count($regions), 'At most 150 points per five-minute group.');
        foreach ($regions as $region) {
            self::assertGreaterThanOrEqual(29.0, $region->lat, $region->id);
            self::assertLessThanOrEqual(47.0, $region->lat, $region->id);
            self::assertGreaterThanOrEqual(-7.0, $region->lon, $region->id);
            self::assertLessThanOrEqual(37.0, $region->lon, $region->id);
        }
        self::assertSame('Europe/Athens', $catalogue->region('med-38n-18e')->timeZone);
    }

    public function testEveryTownHasLocalForecastWeightsAndTheChartRejectsOutsidePoints(): void
    {
        $path = \dirname(__DIR__, 4).'/shared/data';
        $regions = new WeatherRegions($path);
        $catalogue = $regions->catalogue();
        self::assertTrue($regions->usesRegionalWeather('sea:mediterranean'));
        self::assertFalse($regions->usesRegionalWeather('sea:lab-region'));
        /** @var array{towns: list<array{weatherId?: string, pos: array{x:int,z:int}}>} $atlas */
        $atlas = json_decode((string) file_get_contents($path.'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR);
        foreach ($atlas['towns'] as $town) {
            $position = $catalogue->position('sea:mediterranean', $town['pos']['x'], $town['pos']['z']);
            self::assertIsArray($position);
            $weights = $catalogue->weights(...$position);
            self::assertNotEmpty($weights);
            if (isset($town['weatherId'])) {
                self::assertSame($town['weatherId'], array_key_first($weights));
            }
        }
        $this->expectException(\OutOfRangeException::class);
        $catalogue->position('sea:mediterranean', 1_929_871, 0);
    }

    public function testTheLabChartAndItsPortsUseTheIonianCell(): void
    {
        $catalogue = (new WeatherRegions(\dirname(__DIR__, 4).'/shared/data'))->catalogue();

        self::assertSame('med-38n-18e', $catalogue->regionForScene('sea:lab-region', 0.0, -1470.0));
        self::assertSame('med-38n-18e', $catalogue->regionForScene('sea:lab-region', 3999.0, 3999.0));
        self::assertSame('med-38n-18e', $catalogue->regionForScene('port:velastra', 0.0, 0.0));
        self::assertSame('med-38n-18e', $catalogue->regionForScene('port:torre-grigia', 0.0, 0.0));
    }

    public function testAnUnknownSceneIsRefused(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        (new WeatherRegions(\dirname(__DIR__, 4).'/shared/data'))->catalogue()->regionForScene('sea:atlantis', 0.0, 0.0);
    }

    public function testCellIdsUseTheSouthWestCorner(): void
    {
        self::assertSame('med-38n-18e', RegionCatalogue::cellId(38.0, 18.0, 2));
        self::assertSame('med-38n-18e', RegionCatalogue::cellId(39.99, 19.99, 2));
        self::assertSame('med-36n-6w', RegionCatalogue::cellId(36.13, -5.35, 2));
        self::assertSame('med-36n-2w', RegionCatalogue::cellId(36.5, -0.01, 2));
    }

    public function testAGeoSceneMapsWorldMetresToTheSeaCell(): void
    {
        $catalogue = RegionCatalogue::fromArray(self::doc(['sea:med' => ['kind' => 'geo', 'originLat' => 38.5, 'originLon' => 19.5]]));

        self::assertSame('med-38n-18e', $catalogue->regionForScene('sea:med', 0.0, 0.0));
        // 111.32 km north is one degree of latitude: 39.5 N, still the same cell.
        self::assertSame('med-38n-18e', $catalogue->regionForScene('sea:med', 0.0, 111_320.0));
        // 1.2 degrees east of the origin is 20.7 E, the next cell east.
        self::assertSame('med-38n-20e', $catalogue->regionForScene('sea:med', 2 * 111_320.0 * cos(deg2rad(38.5)) * 0.6, 0.0));
    }

    public function testALandCellFallsBackToTheNearestSeaCell(): void
    {
        $catalogue = RegionCatalogue::fromArray(self::doc([]));

        // 40.5 N 22 E is mainland Greece (no cell); the nearest cell point is 38.3 N 20.1 E.
        self::assertSame('med-38n-20e', $catalogue->cellAt(40.5, 22.0));
    }

    public function testRefusesACellWhosePointIsOutsideIt(): void
    {
        $doc = self::doc([]);
        $doc['regions'][0]['lat'] = 40.2;
        $this->expectException(\InvalidArgumentException::class);
        RegionCatalogue::fromArray($doc);
    }

    public function testRefusesAnUnknownTimeZone(): void
    {
        $doc = self::doc([]);
        $doc['regions'][0]['timeZone'] = 'Europe/Atlantis';
        $this->expectException(\InvalidArgumentException::class);
        RegionCatalogue::fromArray($doc);
    }

    /**
     * @param array<string, array<string, mixed>> $scenes
     *
     * @return array{rules: array<string, mixed>, scenes: array<string, array<string, mixed>>, regions: list<array<string, mixed>>}
     */
    private static function doc(array $scenes): array
    {
        return [
            'rules' => ['cellSizeDeg' => 2, 'gameplayWindCapMs' => 25, 'seaStateMinWindMs' => ['breeze' => 5.5, 'rough' => 10.8, 'storm' => 13.9], 'fallback' => ['windFromDeg' => 315, 'windSpeedKn' => 12]],
            'scenes' => $scenes,
            'regions' => [
                ['id' => 'med-38n-18e', 'kind' => 'cell', 'lat' => 38.6, 'lon' => 19.3, 'timeZone' => 'Europe/Athens'],
                ['id' => 'med-38n-20e', 'kind' => 'cell', 'lat' => 38.3, 'lon' => 20.1, 'timeZone' => 'Europe/Athens'],
                ['id' => 'port-piraeus', 'kind' => 'port', 'lat' => 37.94, 'lon' => 23.64, 'timeZone' => 'Europe/Athens'],
            ],
        ];
    }
}
