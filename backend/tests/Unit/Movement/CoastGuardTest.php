<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use App\Movement\Json;
use PHPUnit\Framework\TestCase;

final class CoastGuardTest extends TestCase
{
    public function testKnownPlacesAndTheEdgeMargin(): void
    {
        $coast = MovementFixtures::data()->coastGuard();
        self::assertNull($coast->check(0, -1470), 'Spawn is open water.');
        self::assertSame(CoastGuard::COAST, $coast->check(950, 2520), 'Serra d’Albèra is on land.');
        self::assertSame(CoastGuard::COAST, $coast->check(2380, -1390), 'Sorella Grigia is an island.');
        self::assertSame(CoastGuard::EDGE, $coast->check(3851, -2000));
        self::assertNull($coast->check(3849, -2000));
        self::assertSame(CoastGuard::EDGE, $coast->check(0, -3900));
    }

    /** The banded index must agree with a plain even-odd test over every edge. */
    public function testIndexAgreesWithABruteForceScan(): void
    {
        $raw = file_get_contents(MovementFixtures::sharedDataDir().'/world/lab-region/chart.json');
        self::assertIsString($raw);
        $rings = array_map(
            static fn (mixed $ring): array => array_map(static fn (mixed $p): array => [Json::float(Json::arr($p)['x']), Json::float(Json::arr($p)['z'])], array_values(Json::arr($ring))),
            array_values(Json::arr(Json::decode($raw)['coastlines'] ?? null)),
        );
        self::assertCount(10, $rings);
        $coast = MovementFixtures::data()->coastGuard();

        mt_srand(7);
        $land = 0;
        for ($i = 0; $i < 3000; ++$i) {
            $x = mt_rand(-400000, 400000) / 100;
            $z = mt_rand(-400000, 400000) / 100;
            $expected = false;
            foreach ($rings as $ring) {
                $inside = false;
                $n = \count($ring);
                for ($a = 0, $b = $n - 1; $a < $n; $b = $a++) {
                    [$xa, $za] = $ring[$a];
                    [$xb, $zb] = $ring[$b];
                    if (($za > $z) !== ($zb > $z) && $x < $xa + ($z - $za) * ($xb - $xa) / ($zb - $za)) {
                        $inside = !$inside;
                    }
                }
                $expected = $expected || $inside;
            }
            self::assertSame($expected, $coast->onLand($x, $z), "($x, $z)");
            $land += $expected ? 1 : 0;
        }
        self::assertGreaterThan(300, $land);
    }
}
