<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\Json;
use App\Movement\Leg;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\Trajectory;
use PHPUnit\Framework\TestCase;

/** Replays shared/data/sailing/trajectory-parity.json, written by tools/sailing/trajectory-parity.mjs. */
final class TrajectoryParityTest extends TestCase
{
    public function testMatchesTheReferenceEvaluator(): void
    {
        $raw = file_get_contents(MovementFixtures::sharedDataDir().'/sailing/trajectory-parity.json');
        self::assertIsString($raw);
        $cases = Json::arr(Json::decode($raw)['cases'] ?? null);
        self::assertNotEmpty($cases);
        $checked = 0;
        foreach ($cases as $case) {
            $case = Json::arr($case);
            $name = Json::str($case['name'] ?? null);
            $plan = Json::arr($case['plan'] ?? null);
            $s = Json::arr($plan['start'] ?? null);
            $start = new Pose(Json::float($s['x'] ?? null), Json::float($s['z'] ?? null), Json::float($s['h'] ?? null), Json::float($s['v'] ?? null));
            $legs = array_map(static function (mixed $l): Leg {
                $l = Json::arr($l);

                return new Leg(Json::int($l['ms'] ?? null), Json::float($l['w'] ?? null), Json::float($l['vt'] ?? null), Json::float($l['tau'] ?? null), Json::float($l['s'] ?? null));
            }, array_values(Json::arr($plan['legs'] ?? null)));
            $t0 = Json::int($plan['t0'] ?? null);
            self::assertSame(Json::int($plan['endMs'] ?? null), $t0 + Trajectory::durationMs($legs), $name);

            foreach (Json::arr($case['samples'] ?? null) as $sample) {
                $sample = Json::arr($sample);
                $tMs = Json::int($sample['tMs'] ?? null);
                $p = Trajectory::evaluate($t0, $start, $legs, $tMs);
                $at = \sprintf('%s @%d', $name, $tMs - $t0);
                self::assertEqualsWithDelta(Json::float($sample['x'] ?? null), $p->x, 1e-6, $at.' x');
                self::assertEqualsWithDelta(Json::float($sample['z'] ?? null), $p->z, 1e-6, $at.' z');
                self::assertEqualsWithDelta(0.0, Sailing::angleDelta(Json::float($sample['h'] ?? null), $p->h), 1e-9, $at.' h');
                self::assertEqualsWithDelta(Json::float($sample['v'] ?? null), $p->v, 1e-9, $at.' v');
                self::assertSame($sample['moving'] ?? null, $p->moving, $at.' moving');
                ++$checked;
            }
        }
        self::assertGreaterThan(100, $checked);
    }
}
