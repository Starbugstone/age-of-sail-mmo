<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use App\Movement\Pose;
use PHPUnit\Framework\TestCase;

final class MediterraneanTest extends TestCase
{
    public function testSeteHarbourAndTheOldTownMarkCannotStartACast(): void
    {
        $data = MovementFixtures::data();
        foreach (range(0, 5) as $day) {
            foreach ([[-991104, 601276], [-991129, 601320]] as [$x, $z]) {
                self::assertNull($data->fishingGroundAt(new Pose($x, $z, 0, 0), 'gn-2974733', $day * 86400000));
            }
        }
    }

    public function testEveryReefIsInOpenWaterAndAnchorsOnlyOnItsDay(): void
    {
        $path = \dirname(__DIR__, 4).'/shared/data/world/mediterranean/';
        /** @var array<string, list<array{x:int,z:int,depthM:int}>> $banks */
        $banks = json_decode((string) file_get_contents($path.'banks.json'), true, 32, \JSON_THROW_ON_ERROR);
        $data = MovementFixtures::data();
        $coast = $data->coastGuard();
        self::assertArrayHasKey('gn-3164603', $banks);
        self::assertLessThan(250, \count($banks));
        foreach ($banks as $port => $spots) {
            self::assertCount(3, $spots);
            foreach ($spots as $day => $spot) {
                $ms = $day * 86400000;
                $pose = new Pose($spot['x'], $spot['z'], 0, 0);
                $ground = $data->fishingGroundAt($pose, $port, $ms);
                self::assertNotNull($ground, $port);
                self::assertSame('coastal:'.$port, $ground['id']);
                self::assertLessThanOrEqual(40, $spot['depthM']);
                self::assertNull($coast->check($pose->x, $pose->z));
                self::assertGreaterThan($ground['radiusM'] + 31, $coast->clearance($pose->x, $pose->z, 400));
                self::assertTrue($data->canAnchor($pose, 'hero-merchant', $ms), $port);
                self::assertFalse($data->canAnchor($pose, 'hero-merchant', $ms + 86400000), $port);
                self::assertNull($data->fishingGroundAt($pose, $port, $ms + 86400000));
            }
        }
    }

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

    public function testOffshoreFishingGroundsAreClearOfCoastAndMatchRules(): void
    {
        $path = \dirname(__DIR__, 4).'/shared/data/world/mediterranean/';
        /** @var array{grounds: list<array<string, mixed>>} $catalog */
        $catalog = json_decode((string) file_get_contents($path.'fishing-grounds.json'), true, 32, \JSON_THROW_ON_ERROR);
        $data = MovementFixtures::data();
        $guard = $data->coastGuard();
        $ms = 1797163200000;
        self::assertGreaterThanOrEqual(70, \count($catalog['grounds']));
        foreach ($catalog['grounds'] as $g) {
            $id = (string) $g['id'];
            if ('trolling-lane' === $g['kind']) {
                /** @var array{x:int,z:int} $from */
                $from = $g['from'];
                /** @var array{x:int,z:int} $to */
                $to = $g['to'];
                $mid = new Pose(($from['x'] + $to['x']) / 2, ($from['z'] + $to['z']) / 2, 0.0, 2.5);
                self::assertNull($guard->check($from['x'], $from['z']), $id);
                self::assertNull($guard->check($to['x'], $to['z']), $id);
                self::assertSame($id, $data->offshoreGroundAt($mid, $ms)['id'] ?? null);
                continue;
            }
            /** @var list<array{x:int,z:int}> $spots */
            $spots = $g['spots'];
            foreach ($spots as $s) {
                self::assertNull($guard->check($s['x'], $s['z']), $id);
            }
            $active = $spots[intdiv($ms, 86400000) % \count($spots)];
            $pose = new Pose((float) $active['x'], (float) $active['z'], 0.0, 0.0);
            self::assertSame($id, $data->offshoreGroundAt($pose, $ms)['id'] ?? null);
            if ('bank' === $g['kind']) {
                self::assertTrue($data->canAnchor($pose, 'hero-merchant', $ms), $id.' must allow offshore anchoring');
            }
        }
    }
}
