<?php

declare(strict_types=1);

namespace App\Tests\Unit\Kraken;

use App\Kraken\Encounter;
use App\Kraken\HuntBoundary;
use App\Kraken\Participant;
use App\Kraken\Schedule;
use App\Movement\ChallengeWaters;
use App\Movement\Intent;
use App\Movement\Json;
use App\Movement\Leg;
use App\Movement\MovementData;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Shipyard\Guns;
use App\World\WorldMap;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

final class EncounterTest extends TestCase
{
    private const DATA = __DIR__.'/../../../../shared/data';
    private Schedule $rules;
    private Guns $guns;
    private int $t;
    private Encounter $battle;

    protected function setUp(): void
    {
        $this->rules = new Schedule(self::DATA);
        $this->guns = new Guns(self::DATA);
        $window = $this->rules->window(62345);
        $window['x'] = $window['z'] = 0;
        $window['maxParticipants'] = 4;
        $window['rewardSilver'] = 100;
        $window['rewardPerExtraSilver'] = 0;
        $this->t = $window['startsMs'];
        $this->battle = Encounter::open($this->rules, $window, $this->plan(1), $this->t);
        self::assertTrue($this->battle->join($this->rules, $this->plan(1), $this->t + 800000, 4 + 32 + 64, $this->t));
    }

    private function plan(int $id, float $x = 0, float $heading = 0, float $speed = 0): Plan
    {
        return new Plan($id, 'sea:mediterranean', 1, 1, $this->t, new Pose($x, 0, $heading, $speed), [new Leg(30000, 0, $speed, 1, 4.3)], $this->t + 30000, 'open', ['rev' => 1, 'fromDeg' => 90, 'kn' => 13, 'sea' => 'breeze'], Intent::hold($heading));
    }

    public function testBothKrakenAreAlwaysSomewhereSafeAndMoveOnWhenTheirStayEnds(): void
    {
        $copy = new Schedule(self::DATA);
        $waters = new ChallengeWaters(self::DATA, new MovementData(self::DATA), new ArrayAdapter());
        $seen = $ids = [];
        for ($slot = 62500; $slot < 62504; ++$slot) {
            foreach ([0, 1] as $kraken) {
                $w = $this->rules->window($slot, $kraken);
                $seen[$w['name']] = true;
                $ids[$w['startsMs']] = true;
                foreach ([$w['startsMs'], $w['endsMs'] - 1] as $at) {
                    $open = $copy->open($at);
                    self::assertCount(2, $open);
                    self::assertSame($w, $open[$kraken]);
                    self::assertGreaterThan(500000, hypot($open[0]['x'] - $open[1]['x'], $open[0]['z'] - $open[1]['z']));
                }
                $next = $copy->open($w['endsMs'])[$kraken];
                self::assertSame($w['endsMs'], $next['startsMs']);
                self::assertNotSame($w['name'], $next['name']);
                self::assertSame($w, $copy->near($w['x'], $w['z'], $w['startsMs']));
                self::assertNull($copy->near($w['x'] + 220001, $w['z'], $w['startsMs']));
                self::assertStringContainsString($w['name'].' until '.gmdate('H:i', intdiv($w['endsMs'], 1000)), Schedule::rumour($w));
                foreach ([0, M_PI_2, M_PI, -M_PI_2] as $h) {
                    self::assertTrue($waters->allows(new Pose($w['x'] + $w['radiusM'] * sin($h), $w['z'] + $w['radiusM'] * cos($h), 0, 0)));
                }
            }
        }
        self::assertCount(8, $ids, 'A stay is identified by its start.');
        self::assertCount(count(array_merge(...$this->rules->rules['haunts'])), $seen);
    }

    public function testEachHuntHasAnOpenEscapeRingAndAShortApproachFromANearbyTavern(): void
    {
        $ports = [
            'Northern Adriatic' => 'gn-3174742', // Lido di Jesolo
            'Ionian Sea' => 'gn-2525505', // Brancaleone
            'Gulf of Lion' => 'gn-3129007', // Begur
            'Cretan Sea' => 'gn-253305', // Stalís
        ];
        $map = new WorldMap(self::DATA, new ArrayAdapter());
        $coast = (new MovementData(self::DATA))->coastGuard();
        $limits = Json::decode((string) file_get_contents(self::DATA.'/economy/factions.json'));
        $radius = $this->rules->fight['escapeRadiusM'];
        $shore = $radius + Json::float($limits['challengeMinShoreM']);
        $towns = $map->region()['settlements'];
        foreach (array_merge(...$this->rules->rules['haunts']) as ['name' => $name, 'x' => $x, 'z' => $z]) {
            self::assertNull($coast->check($x, $z), $name);
            self::assertGreaterThan($radius, $coast->edgeRoom($x, $z), $name);
            self::assertGreaterThan($shore, $coast->clearance($x, $z, $shore + 1), $name);
            $nearest = INF;
            foreach ($towns as $town) {
                foreach ([$town['harbour'], $town['quay']] as $point) {
                    $nearest = min($nearest, hypot($point['x'] - $x, $point['z'] - $z));
                }
            }
            self::assertGreaterThan($radius + 1000 * Json::float($limits['challengeMinPortKm']), $nearest, $name);
            $port = $map->settlement($ports[$name]);
            self::assertNotNull($port);
            $a = $port['harbour'];
            $distance = hypot($a['x'] - $x, $a['z'] - $z);
            self::assertLessThan($this->rules->rules['rumourRadiusM'], $distance);
            // A 12 kn reference run should take under an hour before wind or turns.
            self::assertLessThan(12 * 1852 * $this->rules->groundScale, $distance);
            $steps = (int) ceil($distance / 20);
            $clearance = INF;
            for ($i = 0; $i <= $steps; ++$i) {
                $px = $a['x'] + ($x - $a['x']) * $i / $steps;
                $pz = $a['z'] + ($z - $a['z']) * $i / $steps;
                $clearance = min($clearance, $coast->clearance($px, $pz, 32));
            }
            self::assertGreaterThan(30, $clearance, $name);
        }
    }

    public function testDelayedPollUsesTheImpactPoseEvenWhenTheHelmTurnsAfterwards(): void
    {
        $b = $this->battle;
        $impact = $b->pass->impactMs;
        $b->advance($this->rules, $impact - 1);
        self::assertSame(100, $b->ships[1]->hull);
        self::assertSame(8000, $impact - $b->pass->warnMs);
        $b->advance($this->rules, $impact + 8000);
        self::assertSame(75, $b->ships[1]->hull);
        self::assertSame($impact, $b->ships[1]->lastBlowMs);
        self::assertSame('order_unavailable', $b->order($this->rules, $this->guns, 1, 1, 'brace', $impact + 8000, 0));
        self::assertSame(0, $b->order($this->rules, $this->guns, 1, 1, 'repair', $impact + 8000, 0));
        $b->advance($this->rules, $impact + 14999);
        self::assertSame(75, $b->ships[1]->hull);
        $b->advance($this->rules, $impact + 15000);
        self::assertSame(99, $b->ships[1]->hull);
        self::assertSame(2, $b->ships[1]->kits);
        self::assertSame('grab', $b->pass->kind);
        $b->advance($this->rules, $b->pass->impactMs);
        self::assertSame(81, $b->ships[1]->hull);
        self::assertSame($b->pass->impactMs + 5000, $b->ships[1]->gripMs);
        $b->advance($this->rules, $this->t + 9000000);
        self::assertSame('defeat', $b->result);
        self::assertSame('sunk', $b->ships[1]->status);
        self::assertSame(0, $b->shareMinor);
    }

    public function testAJoinAfterTheWarningIsProtectedAndDisconnectedShipsLeave(): void
    {
        $b = $this->battle;
        $at = $b->pass->impactMs;
        self::assertTrue($b->join($this->rules, $this->plan(2), $at + 50000, 0, $at - 1));
        self::assertSame(0, $b->order($this->rules, $this->guns, 1, 1, 'brace', $at - 1000, 0));
        $b->advance($this->rules, $at);
        self::assertSame(93, $b->ships[1]->hull);
        self::assertSame(100, $b->ships[2]->hull);
        $b->advance($this->rules, $at + 50000);
        self::assertSame('withdrawn', $b->ships[2]->status);
        self::assertSame('fighting', $b->ships[1]->status);
    }

    public function testMixedBatterySpendsExactlyOnceAndRequiresHeadingRangeAndTimeForFlight(): void
    {
        $b = $this->battle;
        $at = $this->t + 4000;
        $gun = $b->ships[1];
        self::assertSame('order_unavailable', $b->order($this->rules, $this->guns, 1, 1, 'fire', $at - 500, 2));
        self::assertSame('order_unavailable', $b->order($this->rules, $this->guns, 1, 1, 'fire', $at, 0));
        $gun->track($this->plan(1, 0, M_PI_2), $at + 100000, $b->area, $at);
        self::assertSame('order_unavailable', $b->order($this->rules, $this->guns, 1, 1, 'fire', $at, 2));
        $gun->track($this->plan(1, -520), $at + 100000, $b->area, $at);
        self::assertSame('order_unavailable', $b->order($this->rules, $this->guns, 1, 1, 'fire', $at, 2));
        $gun->track($this->plan(1, -450), $at + 100000, $b->area, $at);
        self::assertCount(1, $gun->aim($this->rules, $this->guns, $b->pass, $at, 10)['rounds']);
        $gun->track($this->plan(1), $at + 100000, $b->area, $at);
        self::assertSame(1, $b->order($this->rules, $this->guns, 1, 1, 'fire', $at, 2));
        self::assertSame(7, $gun->reserve);
        self::assertSame(182, $b->strength);
        self::assertSame('encounter_stale', $b->order($this->rules, $this->guns, 1, 1, 'fire', $at, 2));
        self::assertSame('order_unavailable', $b->order($this->rules, $this->guns, 1, 2, 'fire', $at, 2));
        $b->advance($this->rules, $at + 1000);
        self::assertSame(168, $b->strength);
        self::assertSame(3, $gun->hits);
        self::assertSame(0, $gun->aim($this->rules, $this->guns, $b->pass, $at + 22000, 10)['reloadMs']);
        self::assertCount(2, $gun->aim($this->rules, $this->guns, $b->pass, $at + 22000, 10)['rounds']);
        $gun->track($this->plan(1, 0, M_PI), $at + 100000, $b->area, $at + 2000);
        self::assertSame(0, $b->order($this->rules, $this->guns, 1, 2, 'fire', $at + 2000, 0));
        self::assertSame(4, $gun->reserve);
        self::assertFalse($gun->aim($this->rules, $this->guns, $b->pass, $b->pass->diveMs - 1, 10)['exposed']);
    }

    public function testUnderSailAndOarsCrossingTheBoundaryEndsTheBattleWithoutAPollAtTheEdge(): void
    {
        foreach ([1.2, 6.5] as $speed) {
            $plan = $this->plan(1, 627, M_PI_2, $speed);
            $b = Encounter::open($this->rules, $this->battle->area, $plan, $this->t);
            self::assertTrue($b->join($this->rules, $plan, $this->t + 50000, 0, $this->t));
            $crossing = $b->ships[1]->exitMs;
            self::assertNotNull($crossing);
            self::assertGreaterThan(0, Participant::gap($b->area, $plan->evaluate($crossing - 1)));
            self::assertLessThanOrEqual(0, Participant::gap($b->area, $plan->evaluate($crossing)));
            $b->advance($this->rules, $this->t + 80000);
            self::assertSame('abandoned', $b->result);
            self::assertSame($crossing, $b->resolvedMs);
        }
    }

    public function testExtraGunsScaleFutureDamageWithoutHealingOrCountingEveryArrival(): void
    {
        $b = $this->battle;
        $first = $this->t + 4000;
        self::assertSame(1, $b->order($this->rules, $this->guns, 1, 1, 'fire', $first, 1));
        $b->advance($this->rules, $first + 1000);
        self::assertSame(168, $b->strength);
        foreach ([2, 3, 4] as $id) {
            self::assertTrue($b->join($this->rules, $this->plan($id), $this->t + 50000, 4 + 32 + 64, $first + 1000));
        }
        self::assertSame(1, $b->mostGunners);
        self::assertSame(1, $b->order($this->rules, $this->guns, 2, 1, 'fire', $first + 2000, 1));
        self::assertSame(168, $b->strength);
        $b->advance($this->rules, $first + 3000);
        self::assertSame(158, $b->strength);
        self::assertSame(2, $b->mostGunners);
        $b->ships[1]->status = 'withdrawn';
        self::assertSame(1, $b->order($this->rules, $this->guns, 3, 1, 'fire', $first + 4000, 1));
        self::assertSame(2, $b->mostGunners);
    }

    public function testGripStopsAnImminentExitEvenIfTheCaptainMissesTheWholeHold(): void
    {
        $b = $this->battle;
        $at = $b->pass->impactMs;
        $b->pass->kind = 'grab';
        $b->pass->targetX = 719;
        $b->pass->targetZ = 0;
        $s = $b->ships[1];
        $moving = $this->plan(1, 719 - 4.3 * ($at - $this->t) / 1000, M_PI_2, 1);
        $s->track($moving, $b->endMs, $b->area, $this->t);
        self::assertSame($at + 233, $s->exitMs);
        $b->advance($this->rules, $at + 7000);
        self::assertSame('fighting', $s->status);
        self::assertNull($s->exitMs);
        self::assertSame(Plan::GRIP, $s->plan->end);
        self::assertSame(0.0, $s->plan->evaluate($at + 1000)->v);
        self::assertEqualsWithDelta(719, $s->plan->evaluate($at + 7000)->x, 0.00001);
    }

    public function testTheLastBroadsideCanLandAfterTheFinalShipSinks(): void
    {
        $b = $this->battle;
        $at = $b->pass->impactMs;
        $b->strength = 1;
        $b->ships[1]->hull = 1;
        self::assertSame(1, $b->order($this->rules, $this->guns, 1, 1, 'fire', $at - 1, 1));
        $b->advance($this->rules, $at);
        self::assertSame('sunk', $b->ships[1]->status);
        self::assertSame('', $b->result);
        $b->advance($this->rules, $at + 1000);
        self::assertSame('victory', $b->result);
        self::assertSame(10000, $b->prize($b->ships[1]));
    }

    public function testBreachChoosesTheFreeBroadsideAndAnApproachingHullCannotPassThroughTheMantle(): void
    {
        $lead = $this->plan(1, -34);
        $other = $this->plan(2);
        $b = Encounter::open($this->rules, $this->battle->area, $lead, $this->t, [$other]);
        $clearance = $this->rules->fight['clearanceM'];
        self::assertEqualsWithDelta(-76, $b->pass->x, 0.001);
        foreach ([$lead, $other] as $plan) {
            self::assertGreaterThan($clearance, hypot($plan->start->x - $b->pass->x, $plan->start->z - $b->pass->z));
        }
        $inward = $this->plan(1, -34, -M_PI_2, 2);
        $stopped = HuntBoundary::clip($inward, $b->pass, $clearance, $this->t);
        self::assertSame('contact', $stopped->end);
        self::assertSame(2, $stopped->rev);
        $end = $stopped->evaluate($stopped->endMs);
        self::assertSame(0.0, $end->v);
        self::assertGreaterThan($clearance, $end->x - $b->pass->x);
        self::assertLessThan($clearance + 0.01, $end->x - $b->pass->x);
        $release = $this->plan(1, $end->x, M_PI_2, 1);
        self::assertSame($release, HuntBoundary::clip($release, $b->pass, $clearance, $this->t));
        self::assertSame($inward, HuntBoundary::clip($inward, $b->pass, $clearance, $b->pass->diveMs));
    }

    public function testAtTheExactClearanceTheHelmCanPivotAndLeaveButNotDriveInward(): void
    {
        $pass = $this->battle->pass;
        $clearance = $this->rules->fight['clearanceM'];
        $rim = $pass->x - $clearance;
        foreach ([$rim, $rim + .005] as $x) {
            $in = $this->plan(1, $x, M_PI_2, 1);
            $stop = HuntBoundary::clip($in, $pass, $clearance, $this->t);
            self::assertSame($this->t, $stop->endMs);
            self::assertEquals($stop, HuntBoundary::clip($in, $pass, $clearance, $this->t + 50, fresh: true));
            self::assertSame($this->t + 50, HuntBoundary::clip($in, $pass, $clearance, $this->t + 50)->endMs);
            self::assertSame('contact', $stop->end);
            self::assertSame($pass->diveMs, Plan::fromArray($stop->toArray())->contactUntilMs);
            self::assertArrayNotHasKey('contactUntilMs', $stop->toArray(false));
            $out = $this->plan(1, $x, -M_PI_2, 1);
            self::assertSame($out, HuntBoundary::clip($out, $pass, $clearance, $this->t));
        }
        $turn = new Plan(1, $in->sceneId, 1, 2, $this->t, new Pose($rim, 0, M_PI_2, 0),
            [new Leg(10000, M_PI / 10, 2, 3, 4.3)], $this->t + 10000, 'open', $in->wind, Intent::hold(-M_PI_2));
        $pivot = HuntBoundary::clip($turn, $pass, $clearance, $this->t);
        foreach ([1, 50, 1800] as $lockDelayMs) {
            self::assertEquals($pivot, HuntBoundary::clip($turn, $pass, $clearance, $this->t + $lockDelayMs, fresh: true));
        }
        $end = $pivot->evaluate($pivot->endMs);
        self::assertSame($pivot->endMs, $pivot->contactUntilMs);
        self::assertEqualsWithDelta($rim, $end->x, .000001);
        self::assertEqualsWithDelta(0, $end->z, .000001);
        self::assertEqualsWithDelta(3 * M_PI_2, $end->h, .000001);
    }

    public function testBlockedRimBreachFansOutAroundTheActualTarget(): void
    {
        $lead = $this->plan(1, 692);
        $area = $this->battle->area;
        $first = Encounter::open($this->rules, $area, $lead, $this->t)->pass;
        $blocker = new Plan(2, $lead->sceneId, 1, 1, $this->t, new Pose($first->x, $first->z, 0, 0), [], $this->t, 'open', $lead->wind, $lead->intent);
        $next = Encounter::open($this->rules, $area, $lead, $this->t, [$blocker])->pass;
        self::assertGreaterThanOrEqual(28, hypot($first->x - $next->x, $first->z - $next->z));
        self::assertEqualsWithDelta(58, hypot($lead->start->x - $next->x, $lead->start->z - $next->z), .00001);
        self::assertLessThanOrEqual($area['radiusM'] - 12, hypot($next->x, $next->z));
    }

    public function testCurvedPathsIncludeBriefExcursionsAndLongTangents(): void
    {
        $area = $this->battle->area;
        $base = $this->plan(1, 719.99, 0, 5);
        $orbit = new Leg(3000, -5 * 4.3 / 719.99, 5, 1, 4.3);
        $plan = new Plan(1, $base->sceneId, 1, 1, $this->t, $base->start, array_fill(0, 10, $orbit), $this->t + 30000, 'open', $base->wind, $base->intent);
        self::assertNull(HuntBoundary::exitMs($area, $plan, $this->t));
        // The middle of this turn clips the rim by less than a metre.
        $start = new Pose(719.5, 0, 0.12, 4.0);
        $legs = [new Leg(3000, -0.15, 3.0, 2.3, 4.3)];
        $turn = new Plan(1, $base->sceneId, 1, 1, $this->t, $start, $legs, $this->t + 3000, 'open', $base->wind, $base->intent);
        self::assertGreaterThan(0, Participant::gap($area, $turn->evaluate($turn->endMs)));
        $ms = $this->t;
        while ($ms < $turn->endMs && Participant::gap($area, $turn->evaluate($ms)) > 0) {
            ++$ms;
        }
        self::assertLessThan($turn->endMs, $ms);
        self::assertSame($ms, HuntBoundary::exitMs($area, $turn, $this->t));
        self::assertNull(HuntBoundary::exitMs($area, $turn, $this->t + 2200));
    }

    public function testEqualSharesIncludeTheSunkAndExcludeTheWithdrawn(): void
    {
        $b = $this->battle;
        foreach ([2, 3, 4] as $id) {
            self::assertTrue($b->join($this->rules, $this->plan($id), $this->t + 50000, 0, $this->t));
        }
        self::assertFalse($b->join($this->rules, $this->plan(5), $this->t + 50000, 0, $this->t));
        $b->ships[2]->status = 'sunk';
        $b->ships[3]->status = 'withdrawn';
        $b->strength = 4;
        self::assertSame(1, $b->order($this->rules, $this->guns, 1, 1, 'fire', $this->t + 4000, 1));
        $b->advance($this->rules, $this->t + 9999999);
        self::assertSame('victory', $b->result);
        self::assertSame([1 => 3400, 2 => 3400, 3 => 0, 4 => 3400], array_map($b->prize(...), $b->ships));
        self::assertSame(1, $b->ships[1]->hits);
    }
}
