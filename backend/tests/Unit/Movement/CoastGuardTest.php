<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use PHPUnit\Framework\TestCase;

final class CoastGuardTest extends TestCase
{
    public function testKnownPlacesAndTheEdgeMargin(): void
    {
        $coast = MovementFixtures::data()->coastGuard();
        self::assertNull($coast->check(-1531602, -130436), 'Almería approach is open water.');
        self::assertSame(CoastGuard::COAST, $coast->check(-1531602, -129736), 'Almería landing is on land.');
        self::assertSame(CoastGuard::EDGE, $coast->check(-1929721, -200000));
        self::assertNull($coast->check(-1929719, -200000));
        self::assertSame(CoastGuard::EDGE, $coast->check(0, -1001800));
    }

    /** The banded index must agree with a plain even-odd test over every edge. */
    public function testIndexAgreesWithABruteForceScan(): void
    {
        $packed = file_get_contents(MovementFixtures::sharedDataDir().'/world/mediterranean/shore.bin');
        self::assertIsString($packed);
        $raw = gzdecode($packed);
        self::assertIsString($raw);
        $coast = MovementFixtures::data()->coastGuard();
        mt_srand(7);
        $samples = [];
        for ($i = 0; $i < 48; ++$i) {
            $samples[] = [mt_rand(-1929500, 1929500), mt_rand(-1001500, 1001500)];
        }
        $inside = array_fill(0, count($samples), false);
        $count = 0;
        // Walk the client's closed rings directly, independently of the server band file.
        for ($offset = 0; $offset < strlen($raw);) {
            $length = unpack('V', $raw, $offset);
            self::assertIsArray($length);
            $n = (int) $length[1];
            $values = unpack('V'.($n * 2), $raw, $offset + 4);
            self::assertIsArray($values);
            $offset += 4 + 8 * $n;
            $x = $z = 0;
            $first = null;
            for ($k = 1; $k <= 2 * $n; $k += 2) {
                $dx = (int) $values[$k];
                $dz = (int) $values[$k + 1];
                $u = $x + ($dx > 0x7FFFFFFF ? $dx - 4294967296 : $dx);
                $v = $z + ($dz > 0x7FFFFFFF ? $dz - 4294967296 : $dz);
                if (null !== $first) {
                    foreach ($samples as $i => [$px, $pz]) {
                        if (($z > $pz) !== ($v > $pz) && $px < $x + ($pz - $z) * ($u - $x) / ($v - $z)) {
                            $inside[$i] = !$inside[$i];
                        }
                    }
                }
                $first ??= [$u, $v];
                $x = $u;
                $z = $v;
            }
            self::assertSame($first, [$x, $z]);
            $count += $n;
        }
        self::assertGreaterThan(600000, $count);
        foreach ($samples as $i => [$x,$z]) {
            self::assertSame($inside[$i], $coast->onLand($x, $z), "($x, $z)");
        }
    }
}
