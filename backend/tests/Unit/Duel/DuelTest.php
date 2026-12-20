<?php

declare(strict_types=1);

namespace App\Tests\Unit\Duel;

use App\Duel\Broadside;
use App\Duel\Duel;
use App\Duel\Duelist;
use App\Duel\Rules;
use App\Movement\ChallengeWaters;
use App\Movement\Intent;
use App\Movement\Leg;
use App\Movement\MovementData;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Shipyard\Guns;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

final class DuelTest extends TestCase
{
    private const DATA = __DIR__.'/../../../../shared/data';
    private const T = 1795532400000;
    private const X = -968000;
    private const Z = 448000;
    private const FLAGS = 4 | 32 | 64;
    private Rules $rules;
    private MovementData $data;

    protected function setUp(): void
    {
        $this->data = new MovementData(self::DATA);
        $waters = new ChallengeWaters(self::DATA, $this->data, new ArrayAdapter());
        $this->rules = new Rules(self::DATA, $waters, new Guns(self::DATA), $this->data);
    }

    private function plan(int $id, float $dx, float $dz = 0, float $h = 0, float $speed = 0, float $yaw = 0): Plan
    {
        $pose = new Pose(self::X + $dx, self::Z + $dz, $h, $speed);
        $legs = $speed ? [new Leg(30000, $yaw, $speed, 1, 1)] : [];

        return new Plan($id, 'sea:mediterranean', 1, 1, self::T, $pose, $legs, self::T + ($speed ? 30000 : 0), 'open',
            ['rev' => 0, 'fromDeg' => 12, 'kn' => 10, 'sea' => 'breeze'], Intent::hold($h));
    }

    private function duel(float $x = 230, float $z = 0): Duel
    {
        $a = new Duelist('Alice', 'hero-merchant', self::FLAGS, 4, 100, $this->plan(1, 0), self::T + 600000);
        $b = new Duelist('Bob', 'hero-merchant', self::FLAGS, 4, 100, $this->plan(2, $x, $z), self::T + 600000);
        $duel = new Duel($a, $b, self::T - 6000, self::T + 24000, self::T - 6000, id: 7);
        self::assertSame(0, $duel->order($this->rules, 2, 1, 'accept', '', self::T - 6000));
        $duel->advance($this->rules, self::T);
        self::assertSame('fighting', $duel->snapshot($this->rules, 1, self::T)['phase']);

        return $duel;
    }

    public function testCapsuleIntersectionsUseTheActualWaterline(): void
    {
        $hull = $this->data->hull('hero-merchant');
        self::assertNotNull($hull);
        $from = new Pose(0, 0, 0, 0);
        self::assertEqualsWithDelta(96, Broadside::contact($from, M_PI_2, new Pose(100, 0, 0, 0), $hull), 1e-8);
        self::assertEqualsWithDelta(85, Broadside::contact($from, M_PI_2, new Pose(100, 0, M_PI_2, 0), $hull), 1e-8);
        self::assertEqualsWithDelta(100, Broadside::contact($from, M_PI_2, new Pose(100, 15, 0, 0), $hull), 1e-5);
        self::assertSame(INF, Broadside::contact($from, M_PI_2, new Pose(100, 15.1, 0, 0), $hull));
        self::assertSame(INF, Broadside::contact($from, M_PI_2, new Pose(-100, 0, 0, 0), $hull));
        self::assertSame(0.0, Broadside::contact($from, M_PI_2, $from, $hull));
    }

    public function testBearingLeadAndTargetMotionCanTurnTheSameBroadsideIntoASplash(): void
    {
        $fight = $this->duel(437, 44);
        $shot = $fight->snapshot($this->rules, 1, self::T);
        self::assertSame('starboard', $shot['side']);
        self::assertLessThan(0, $shot['errorDeg']);
        self::assertTrue($shot['bears']);
        $fight->defender->plan = $this->plan(2, 437, 44, speed: 6.9);
        $moving = $fight->snapshot($this->rules, 1, self::T);
        self::assertEquals($shot['errorDeg'], $moving['errorDeg']);
        self::assertTrue($moving['canFire']);
        self::assertFalse($moving['bears']);
        self::assertSame(1, $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        self::assertSame([0, 0, 0], array_column($fight->volleys[0]['rounds'], 'damage'));
        foreach ($fight->volleys[0]['rounds'] as $splash) {
            self::assertArrayNotHasKey('hitX', $splash);
            self::assertArrayNotHasKey('hitZ', $splash);
        }
        self::assertSame(7, $fight->challenger->reserve);
        $fight->advance($this->rules, self::T + 5000);
        self::assertSame(0, $fight->challenger->hits);
        self::assertSame(100, $fight->defender->hull);
    }

    public function testEachRoundUsesTheTurningDefendersHullAtItsOwnImpactTime(): void
    {
        foreach (['starboard' => 1, 'port' => -1] as $side => $sign) {
            $fight = $this->duel(230 * $sign);
            $fight->challenger->plan = $this->plan(1, 0, speed: 5);
            $target = $fight->defender->plan = $this->plan(2, 230 * $sign, h: 0.25, speed: 5.5, yaw: 0.12);
            self::assertSame(1, $fight->order($this->rules, 1, 1, 'fire', $side, self::T));
            $saved = Duel::restore(7, $fight->record());
            $rounds = $saved->volleys[0]['rounds'];
            self::assertCount(3, $rounds);
            foreach ($rounds as $round) {
                self::assertGreaterThan(0, $round['damage']);
                $hitX = $round['hitX'] ?? self::fail('Missing hitX on a hit.');
                $hitZ = $round['hitZ'] ?? self::fail('Missing hitZ on a hit.');
                // The ship to starboard presents its port side and vice versa.
                self::assertEqualsWithDelta(-4 * $sign, $hitX, 1e-7);
                $pose = $target->evaluate($round['dueMs']);
                $x = $pose->x + $hitX * cos($pose->h) + $hitZ * sin($pose->h);
                $z = $pose->z - $hitX * sin($pose->h) + $hitZ * cos($pose->h);
                self::assertEqualsWithDelta($round['x'], $x, 1e-7);
                self::assertEqualsWithDelta($round['z'], $z, 1e-7);
            }
        }
    }

    public function testEarlierWorldOnlyVolleysCanStillBeReadAndResolved(): void
    {
        $fight = $this->duel();
        $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T);
        foreach ($fight->volleys[0]['rounds'] as $i => $round) {
            unset($fight->volleys[0]['rounds'][$i]['hitX'], $fight->volleys[0]['rounds'][$i]['hitZ']);
        }
        $saved = Duel::restore(7, $fight->record());
        $saved->advance($this->rules, self::T + 3000);
        $seen = $saved->snapshot($this->rules, 2, self::T + 3000);
        self::assertSame($fight->volleys, $seen['volleys']);
        self::assertSame(86, $seen['hull']);
    }

    public function testOutsideTheArcWrongSideAndShortGunsDoNotSpend(): void
    {
        $fight = $this->duel(230, -160);
        self::assertFalse($fight->snapshot($this->rules, 1, self::T)['canFire']);
        self::assertSame('duel_angle', $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        $fight->defender->plan = $this->plan(2, 490);
        self::assertSame('duel_angle', $fight->order($this->rules, 1, 1, 'fire', 'port', self::T));
        $fight->challenger->refits = 4;
        $short = $fight->snapshot($this->rules, 1, self::T);
        self::assertSame(450, $short['maxRangeM']);
        self::assertSame(-1, $short['reloadMs']);
        self::assertSame('duel_range', $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        self::assertSame(4, $fight->challenger->pairs);
        self::assertSame(1, $fight->challenger->revision);
        $fight->challenger->refits = self::FLAGS;
        self::assertSame(1, $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        self::assertSame([2], array_column($fight->volleys[0]['rounds'], 'station'));
        self::assertSame(30000, $fight->snapshot($this->rules, 1, self::T)['reloadMs']);
        $fight->defender->plan = $this->plan(2, 440);
        self::assertSame(0, $fight->order($this->rules, 1, 2, 'fire', 'starboard', self::T));
        self::assertSame([1, 3], array_column($fight->volleys[1]['rounds'], 'station'));
        self::assertSame(7, $fight->challenger->reserve);
        self::assertSame('duel_reload', $fight->order($this->rules, 1, 3, 'fire', 'starboard', self::T));
        $fight->challenger->plan = $this->plan(1, 0, h: M_PI);
        self::assertSame(0, $fight->order($this->rules, 1, 3, 'fire', 'port', self::T));
        self::assertSame(4, $fight->challenger->reserve);
        self::assertSame(3, $fight->challenger->pairs);
    }

    public function testCrewAndSlotBudgetAreEnforcedAtTheGuns(): void
    {
        $guns = $this->rules->guns;
        self::assertCount(3, $guns->battery('hero-merchant', self::FLAGS));
        self::assertCount(1, $guns->battery('lateen-coaster', 4));
        self::assertSame([], $guns->battery('lateen-coaster', 8));
        self::assertSame([], $guns->battery('hero-merchant', 8 | 32 | 128));
        self::assertSame([], $guns->battery('hero-merchant', 4 | 8));
        self::assertSame([], $guns->battery('hero-merchant', 32));
    }

    public function testSimultaneousLethalRoundsDrawAcrossAStoredReplay(): void
    {
        $fight = $this->duel();
        $fight->challenger->hull = $fight->defender->hull = 4;
        self::assertSame(1, $fight->order($this->rules, 2, 2, 'fire', 'port', self::T));
        self::assertSame(1, $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        $fight = Duel::restore(7, $fight->record());
        $fight->advance($this->rules, self::T + 1999);
        self::assertSame('', $fight->defender->result);
        $fight->advance($this->rules, self::T + 8000);
        self::assertSame(self::T + 2000, $fight->resolvedMs);
        foreach ([$fight->challenger, $fight->defender] as $ship) {
            self::assertSame('draw', $ship->result);
            self::assertSame(0, $ship->hull);
            self::assertSame(1, $ship->hits);
        }
        $after = $fight->record();
        $fight->advance($this->rules, self::T + 50000);
        self::assertSame($after, $fight->record());
    }

    public function testPendingFinalRoundLandsBeforeTimeoutOrExhaustionDraw(): void
    {
        $fight = $this->duel();
        $fight->challenger->pairs = $fight->defender->pairs = 0;
        $fight->challenger->reserve = 1;
        $fight->defender->hull = 4;
        self::assertSame(0, $fight->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        self::assertCount(1, $fight->volleys[0]['rounds']);
        self::assertSame('duel_ammo', $fight->order($this->rules, 1, 2, 'fire', 'starboard', self::T));
        $other = Duel::restore(7, $fight->record());
        $other->defender->hull = 100;
        $fight->advance($this->rules, self::T + 500000);
        self::assertSame('victory', $fight->challenger->result);
        self::assertSame('defeat', $fight->defender->result);
        $other->advance($this->rules, self::T + 2100);
        self::assertSame(96, $other->defender->hull);
        self::assertSame('draw', $other->challenger->result);
        self::assertSame(self::T + 2000, $other->resolvedMs);
        $timeout = $this->duel();
        $timeout->advance($this->rules, self::T + 500000);
        self::assertSame('draw', $timeout->defender->result);
        self::assertSame(self::T + 480000, $timeout->resolvedMs);
    }

    public function testSeparationAndShelterEndCombatWithoutDamage(): void
    {
        $fight = $this->duel(500);
        $fight->defender->plan = $this->plan(2, 500, h: M_PI_2, speed: 8);
        $fight->advance($this->rules, self::T + 29000);
        self::assertSame('withdrew', $fight->challenger->result);
        self::assertSame('escaped', $fight->defender->result);
        self::assertSame(self::T + 25000, $fight->resolvedMs);
        $other = $this->duel();
        self::assertSame(1, $other->order($this->rules, 1, 1, 'fire', 'starboard', self::T));
        $spawn = $this->data->spawn();
        $other->defender->plan = $this->plan(2, $spawn->x - self::X, $spawn->z - self::Z);
        $other->advance($this->rules, self::T + 1500);
        self::assertSame('sheltered', $other->defender->result);
        $other->advance($this->rules, self::T + 3000);
        self::assertSame(100, $other->defender->hull);
    }

    public function testTurningBackGetsEscapeCreditDespiteEarlierSharedTravel(): void
    {
        $fight = $this->duel(230);
        // Both have sailed east. The leading ship stopped and the follower turned west.
        $fight->challenger->plan = $this->plan(1, 701, h: -M_PI_2, speed: 2);
        $fight->defender->plan = $this->plan(2, 1400);
        $fight->challenger->survey($this->rules, self::T);
        $fight->defender->survey($this->rules, self::T);
        self::assertSame(0, $fight->challenger->shelterMs);
        $resumed = Duel::restore(7, $fight->record());
        self::assertSame(0, $resumed->defender->shelterMs);
        $resumed->advance($this->rules, self::T + 1000);
        self::assertSame('escaped', $resumed->challenger->result);
        self::assertSame('withdrew', $resumed->defender->result);
    }

    public function testTheFirstProtectedSampleIsRememberedAcrossPollsAndReplacedOnCourseChange(): void
    {
        // Forty metres outside the 12 km refuge east of Famagusta.
        $x = 1674157 - self::X;
        $z = -319595 - self::Z;
        $fight = $this->duel();
        $ship = $fight->challenger;
        $ship->plan = $this->plan(1, $x, $z, -M_PI_2, 4);
        $ship->survey($this->rules, self::T);
        $fight->defender->plan = $this->plan(2, $x + 230, $z);
        $fight->defender->survey($this->rules, self::T);
        self::assertSame(self::T + 10000, $ship->shelterMs);
        $fight->advance($this->rules, self::T + 9300);
        self::assertSame(0, $fight->resolvedMs);
        $loaded = Duel::restore(7, $fight->record());
        $loaded->advance($this->rules, self::T + 23500);
        self::assertSame(self::T + 10000, $loaded->resolvedMs);
        self::assertSame('sheltered', $loaded->challenger->result);
        $ship->plan = $this->plan(1, $x, $z, M_PI_2, 4);
        $ship->survey($this->rules, self::T + 9300);
        self::assertNull($ship->shelterMs);
        $fight->advance($this->rules, self::T + 23500);
        self::assertSame(0, $fight->resolvedMs);
    }
}
