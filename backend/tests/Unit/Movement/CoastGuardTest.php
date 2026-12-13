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
        self::assertNull($coast->check(-234165, 826577), 'Venice approach is open water.');
        self::assertSame(CoastGuard::COAST, $coast->check(-234165, 827277), 'Venice landing is on land.');
        self::assertSame(CoastGuard::EDGE, $coast->check(-1929721, -200000));
        self::assertNull($coast->check(-1929719, -200000));
        self::assertSame(CoastGuard::EDGE, $coast->check(0, -1001800));
    }

    /** The banded index must agree with a plain even-odd test over every edge. */
    public function testIndexAgreesWithABruteForceScan(): void
    {
        $raw = file_get_contents(MovementFixtures::sharedDataDir().'/world/mediterranean/coast.json');
        self::assertIsString($raw);
        $rings = array_map(
            static fn (mixed $ring): array => array_map(static fn (mixed $p): array => [Json::float(Json::arr($p)['x']), Json::float(Json::arr($p)['z'])], array_values(Json::arr($ring))),
            array_values(Json::arr(Json::decode($raw)['coastlines'] ?? null)),
        );
        self::assertCount(260, $rings);
        $coast = MovementFixtures::data()->coastGuard();

        mt_srand(7);
        $land = 0;
        for ($i = 0; $i < 300; ++$i) {
            $x = mt_rand(-1929869, 1929869);
            $z = mt_rand(-1001879, 1001879);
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
        self::assertGreaterThan(100, $land);
    }
}
