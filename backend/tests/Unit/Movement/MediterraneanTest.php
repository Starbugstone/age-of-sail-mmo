<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use PHPUnit\Framework\TestCase;

final class MediterraneanTest extends TestCase
{
    public function testTheSpawnAndEveryShoreCrossingUseTheServerCoastline(): void
    {
        $path = \dirname(__DIR__, 4).'/shared/data/world/mediterranean/';
        $read = static fn (string $file): mixed => json_decode((string) file_get_contents($path.$file), true, 32, \JSON_THROW_ON_ERROR);
        /** @var array{bounds: array{minX: int, maxX: int, minZ: int, maxZ: int}, spawn: array{pos: array{x:int,z:int}}, chart: string} $manifest */
        $manifest = $read('manifest.json');
        $guard = MovementFixtures::data()->coastGuard();
        $pos = $manifest['spawn']['pos'];
        self::assertNull($guard->check($pos['x'], $pos['z']));
        /** @var array<string,list<array{id:string,landing:array{x:int,z:int},approach:array{x:int,z:int}}>> $atlas */
        $atlas = $read('atlas.json');
        $places = array_merge($atlas['towns'], $atlas['sites']);
        self::assertCount(\count($places), array_unique(array_column($places, 'id')));
        foreach ($places as $place) {
            self::assertSame(CoastGuard::COAST, $guard->check($place['landing']['x'], $place['landing']['z']), $place['id']);
            self::assertNull($guard->check($place['approach']['x'], $place['approach']['z']), $place['id']);
            self::assertGreaterThan(18, $guard->clearance($place['approach']['x'], $place['approach']['z'], 40), $place['id']);
        }
    }

    public function testTheVeniceSpawnHasASailablePassagePastTheLido(): void
    {
        $data = MovementFixtures::data();
        $guard = $data->coastGuard();
        $start = $data->spawn();
        $x = $start->x;
        $z = $start->z;
        // A test voyage through the inlets, sampled more finely than a ship length.
        foreach ([[-232855, 827205], [-232055, 826415], [-230595, 826415], [-229515, 827495], [-229255, 827635], [-227635, 827635], [-227135, 827235], [-226135, 827235], [-225145, 826395], [-220395, 826395], [-216995, 822995]] as [$u,$v]) {
            $steps = (int) ceil(hypot($u - $x, $v - $z) / 15);
            for ($n = 0; $n < $steps; ++$n) {
                $px = $x + ($u - $x) * $n / $steps;
                $pz = $z + ($v - $z) * $n / $steps;
                self::assertNull($guard->check($px, $pz));
                self::assertGreaterThan(40.0, $guard->clearance($px, $pz, 50));
            }
            $x = $u;
            $z = $v;
        }
    }
}
