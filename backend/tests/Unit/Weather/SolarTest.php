<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use App\Weather\Solar;
use PHPUnit\Framework\TestCase;

/** Replays shared/data/ocean/solar-parity.json, made by tools/weather/solar-parity.mjs. */
final class SolarTest extends TestCase
{
    public function testMatchesTheJavaScriptFixture(): void
    {
        $fixture = json_decode((string) file_get_contents(\dirname(__DIR__, 4).'/shared/data/ocean/solar-parity.json'), true, 16, \JSON_THROW_ON_ERROR);
        self::assertIsArray($fixture);
        $toleranceMs = $fixture['toleranceMs'];
        $toleranceDeg = $fixture['toleranceDeg'];
        self::assertSame(1000, $toleranceMs);
        self::assertIsArray($fixture['cases']);
        self::assertCount(48, $fixture['cases']);

        foreach ($fixture['cases'] as $case) {
            self::assertIsArray($case);
            $t = Solar::sunTimes($case['date'], (float) $case['lat'], (float) $case['lon']);
            self::assertSame($case['polar'], $t->polar, $case['id']);
            self::assertEqualsWithDelta($case['solarNoonMs'], $t->solarNoonMs, $toleranceMs, $case['id'].' noon');
            if (null === $case['polar']) {
                self::assertEqualsWithDelta($case['sunriseMs'], $t->sunriseMs, $toleranceMs, $case['id'].' sunrise');
                self::assertEqualsWithDelta($case['sunsetMs'], $t->sunsetMs, $toleranceMs, $case['id'].' sunset');
            } else {
                self::assertNull($t->sunriseMs);
                self::assertNull($t->sunsetMs);
            }
            foreach ($case['elevations'] as $e) {
                self::assertEqualsWithDelta($e['deg'], Solar::elevationDeg($e['utcMs'], (float) $case['lat'], (float) $case['lon']), $toleranceDeg, $case['id'].' elevation');
            }
        }
    }

    public function testIonianSunriseAndSunsetOnTheDayOfWriting(): void
    {
        // 38.6 N 19.3 E on 2026-12-13: about 07:52 and 17:22 Athens time (UTC+2).
        $t = Solar::sunTimes('2026-12-13', 38.6, 19.3);

        self::assertNotNull($t->sunriseMs);
        self::assertNotNull($t->sunsetMs);
        self::assertSame('2026-12-13 05', gmdate('Y-m-d H', intdiv($t->sunriseMs, 1000)));
        self::assertSame('2026-12-13 15', gmdate('Y-m-d H', intdiv($t->sunsetMs, 1000)));
    }

    public function testRefusesAMalformedDate(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        Solar::sunTimes('2026-02-30', 38.0, 19.0);
    }
}
