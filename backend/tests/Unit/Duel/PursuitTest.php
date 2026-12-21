<?php

declare(strict_types=1);

namespace App\Tests\Unit\Duel;

use App\Duel\Duel;
use App\Duel\Duelist;
use App\Duel\Pursuit;
use App\Duel\Rules;
use App\Movement\ChallengeWaters;
use App\Movement\Intent;
use App\Movement\Leg;
use App\Movement\MovementData;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Shipyard\Guns;
use App\Shipyard\Refits;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

final class PursuitTest extends TestCase
{
    private const SHARED = __DIR__.'/../../../../shared/data';
    private const NOW = 1797163200000;
    private const X = 110122;
    private const Z = -209138;
    private Rules $rules;

    protected function setUp(): void
    {
        $data = new MovementData(self::SHARED);
        $waters = new ChallengeWaters(self::SHARED, $data, new ArrayAdapter());
        $this->rules = new Rules(self::SHARED, $waters, new Guns(self::SHARED), $data);
    }

    private function plan(int $id, Pose $pose, float $scale = 1): Plan
    {
        return new Plan($id, 'sea:mediterranean', 1, 1, self::NOW, $pose, [new Leg(30000, 0, $pose->v, 1, $scale)], self::NOW + 30000, 'open',
            ['rev' => 0, 'fromDeg' => 315.0, 'kn' => 12.0, 'sea' => 'breeze'], Intent::hold($pose->h));
    }

    private function fight(int $distance = 230, int $pairs = 3, ?Duelist $escort = null, int $headStartMs = 15000): Duel
    {
        $origin = new Pose(self::X, self::Z, 0, 0);
        $player = new Duelist('Player', 'hero-merchant', Refits::fourPounders(3), 2, 100, $this->plan(7, $origin), self::NOW + 300000);
        $npc = new Pursuit('pirate', ['x' => $origin->x, 'z' => $origin->z], self::NOW, $escort);
        $end = self::NOW + 255000;
        $enemy = new Duelist('Pirate', 'hero-merchant', Refits::fourPounders($pairs), 6, 100,
            $this->plan(-30, new Pose(self::X + $distance, self::Z, 3 * M_PI_2, 1)), $end);
        $fight = new Duel($player, $enemy, self::NOW, 0, self::NOW, 11, startMs: self::NOW + $headStartMs, endMs: $end, npc: $npc);
        $fight->advance($this->rules, self::NOW);

        return $fight;
    }

    public function testTheSameFightIsIndependentOfPollingAndReloadsOnlyFireWhenAligned(): void
    {
        $fight = $this->fight(650);
        $late = Duel::restore(11, $fight->record());
        self::assertSame('pursue', $fight->npc?->tactic);
        $fight->advance($this->rules, self::NOW + 8000);
        self::assertLessThan(650, $fight->snapshot($this->rules, 7, self::NOW + 8000)['rangeM']);
        $warning = null;
        for ($ms = 8100; $ms < 116000; $ms += 700) {
            $fight->advance($this->rules, self::NOW + $ms);
            $report = $fight->snapshot($this->rules, 7, self::NOW + $ms);
            if ($report['npc']['warningMs'] > 0) {
                $warning ??= $ms + $report['npc']['warningMs'];
            }
            $fight = Duel::restore(11, $fight->record());
        }
        $fight->advance($this->rules, self::NOW + 116000);
        $late->advance($this->rules, self::NOW + 116000);
        self::assertSame($fight->record(), $late->record());
        self::assertNotNull($warning);
        self::assertGreaterThanOrEqual(3, count($fight->volleys));
        self::assertGreaterThanOrEqual(self::NOW + max(15000, $warning), $fight->volleys[0]['atMs']);
        $last = [];
        foreach ($fight->volleys as $volley) {
            self::assertSame(-30, $volley['actorId']);
            self::assertSame([4, 4, 4], array_column($volley['rounds'], 'damage'));
            $side = $volley['side'];
            self::assertGreaterThanOrEqual(22000, $volley['atMs'] - ($last[$side] ?? 0));
            $last[$side] = $volley['atMs'];
        }
        self::assertSame(2, $fight->challenger->pairs);
        self::assertSame(0, $fight->challenger->fired);
    }

    public function testAStoredPursuitKeepsItsOpeningConditionWithoutRearmingOrHealing(): void
    {
        $fight = $this->fight();
        $record = $fight->npc?->record();
        self::assertNotNull($record);
        self::assertArrayNotHasKey('startHull', $record);
        $fight->npc = Pursuit::restore($record + ['startHull' => 42]);
        $fight->challenger->hull = 42;
        $fight->advance($this->rules, self::NOW + 20000);
        $returned = Duel::restore(11, $fight->record());
        self::assertSame(42, $returned->npc?->startHull);
        self::assertSame(30, $returned->challenger->hull);
        self::assertSame(42, $returned->snapshot($this->rules, 7, self::NOW + 20000)['npc']['startHull']);
        $returned->advance($this->rules, self::NOW + 200000);
        self::assertSame(0, $returned->challenger->hull);
        self::assertSame('defeat', $returned->challenger->result);
    }

    public function testPatrolFinishesTurningWhenAMerchantRowsBeyondTheApproachDistance(): void
    {
        $fight = $this->fight(394);
        $fight->challenger->plan = $this->plan(7, new Pose(self::X, self::Z, 3 * M_PI_2, 1.1913), $this->rules->data->voyage()->groundScale);
        $late = Duel::restore(11, $fight->record());
        $fight->advance($this->rules, self::NOW + 2000);
        $report = $fight->snapshot($this->rules, 7, self::NOW + 2000);
        self::assertGreaterThan($this->rules->npc['engageM'], $report['rangeM']);
        self::assertSame('broadside', $report['npc']['tactic']);
        $fight = Duel::restore(11, $fight->record());
        $fight->advance($this->rules, self::NOW + 21000);
        $late->advance($this->rules, self::NOW + 21000);
        self::assertSame($fight->record(), $late->record());
        self::assertSame(3, $fight->defender->hits);
        self::assertSame(88, $fight->challenger->hull);
        self::assertSame('pursue', $fight->npc?->tactic);
    }

    public function testAnAlliedEscortFinishesItsOwnTurnWhileThePirateGivesChase(): void
    {
        $guard = new Duelist('Escort', 'hero-merchant', Refits::fourPounders(3), 6, 100,
            $this->plan(-32, new Pose(self::X + 794, self::Z, 3 * M_PI_2, 1.16)), self::NOW + 255000);
        $fight = $this->fight(400, escort: $guard);
        self::assertSame('pursue', $fight->npc?->tactic);
        $fight = Duel::restore(11, $fight->record());
        $fight->advance($this->rules, self::NOW + 2000);
        $escort = $fight->member(-32);
        $aim = $this->rules->aim($escort, $fight->defender, self::NOW + 2000);
        self::assertGreaterThan($this->rules->npc['engageM'], $aim['rangeM']);
        self::assertSame('reefed', $escort->plan->intent->sails);
        $fight->advance($this->rules, self::NOW + 21000);
        self::assertSame(3, $escort->hits);
        self::assertSame(0, $fight->challenger->hits);
        self::assertSame(88, $fight->defender->hull);
    }

    public function testAPirateThatCannotGainUpwindTriesALongerShotUnderReefedSail(): void
    {
        // The player rows at 312 degrees. The pirate follows eight degrees
        // off that course, just outside the normal distance to start a turn.
        $fight = $this->fight(404, headStartMs: 0);
        $bearing = deg2rad(304);
        $scale = $this->rules->data->voyage()->groundScale;
        $player = new Pose(self::X, self::Z, deg2rad(312), 1.1913);
        $pirate = new Pose(self::X - 404 * sin($bearing), self::Z - 404 * cos($bearing), $bearing, 1.18);
        $fight->challenger->plan = $this->plan(7, $player, $scale);
        $fight->defender->plan = $this->plan(-30, $pirate, $scale);
        $fight->advance($this->rules, self::NOW + 4000);
        self::assertSame('broadside', $fight->npc?->tactic);
        self::assertSame('reefed', $fight->defender->plan->intent->sails);
        self::assertSame([], $fight->volleys);
        $fight->advance($this->rules, self::NOW + 22000);
        self::assertSame(3, $fight->defender->hits);
    }

    public function testAFasterShipCanPullOutOfGunRangeDuringTheTurn(): void
    {
        $fight = $this->fight(394);
        $fight->challenger->plan = $this->plan(7, new Pose(self::X, self::Z, 3 * M_PI_2, 5), $this->rules->data->voyage()->groundScale);
        $fight->advance($this->rules, self::NOW + 4000);
        $report = $fight->snapshot($this->rules, 7, self::NOW + 4000);
        self::assertGreaterThan(450, $report['rangeM']);
        self::assertSame('pursue', $report['npc']['tactic']);
        self::assertSame(-1, $report['npc']['warningMs']);
        $fight->advance($this->rules, self::NOW + 24000);
        self::assertSame([], $fight->volleys);
    }

    public function testCrossingTheBowGivesTheOppositeBatteryItsOwnWarning(): void
    {
        $fight = $this->fight(100, headStartMs: 0);
        $turn = $fight->defender->plan->intent->headingDeg;
        $fight->challenger->plan = $this->plan(7, new Pose(self::X, self::Z, deg2rad($turn), 5), $this->rules->data->voyage()->groundScale);
        $fight = Duel::restore(11, $fight->record());
        $fight->advance($this->rules, self::NOW + 2000);
        self::assertGreaterThan(90, abs($fight->defender->plan->intent->headingDeg - $turn));
        $report = $fight->snapshot($this->rules, 7, self::NOW + 2000);
        self::assertSame($this->rules->npc['warningMs'], $report['npc']['warningMs']);
        self::assertSame([], $fight->volleys);
    }

    public function testAnEnemyReachingShelterDuringWithdrawalEndsTheFightBeforeImpact(): void
    {
        $fight = $this->fight();
        $npc = $fight->npc ?? self::fail('Missing patrol');
        $npc->origin = ['x' => -1102793, 'z' => -150409];
        $npc->retreatMs = self::NOW;
        $fight->challenger->plan = $this->plan(7, new Pose(-1102793, -150409, M_PI, 0));
        $fight->defender->plan = $this->plan(-30, new Pose(-1102793, -150955, M_PI, 5));
        $fight->defender->hull = 32;
        $fight->pending[] = [self::NOW + 1000, 7, 4];
        $fight->advance($this->rules, self::NOW + 15000);
        self::assertSame('sheltered', $fight->challenger->result);
        self::assertSame(32, $fight->defender->hull);
    }

    public function testAHeavyHitMakesTheEnemyTurnAwayBeforeVictory(): void
    {
        $fight = $this->fight();
        $fight->advance($this->rules, self::NOW + 16000);
        $fight->defender->hull = 40;
        $fight->pending[] = [self::NOW + 17000, 7, 6];
        $fight->advance($this->rules, self::NOW + 18000);
        self::assertSame('retreat', $fight->npc?->tactic);
        self::assertSame('full', $fight->defender->plan->intent->sails);
        self::assertSame('', $fight->challenger->result);
        $from = $fight->snapshot($this->rules, 7, self::NOW + 18000);
        self::assertSame(self::NOW + 30000, $from['endMs']);
        $shots = $fight->defender->fired;
        // A round due exactly when the withdrawal ends cannot hit the departing ship.
        $fight->pending[] = [$from['endMs'], 7, 6];
        $fight = Duel::restore(11, $fight->record());
        $fight->advance($this->rules, self::NOW + 29999);
        self::assertTrue($fight->accepted());
        $fight->advance($this->rules, self::NOW + 30000);
        self::assertSame('victory', $fight->challenger->result);
        self::assertSame(34, $fight->defender->hull);
        self::assertSame(1, $fight->challenger->hits);
        self::assertSame($shots, $fight->defender->fired);
        self::assertGreaterThan($from['rangeM'], $fight->snapshot($this->rules, 7, self::NOW + 30000)['rangeM']);
    }

    public function testTheClockAndLeaseAreIndependentOfTheScheduledCrews(): void
    {
        $fight = $this->fight(pairs: 1);
        $fight->advance($this->rules, self::NOW + 300000);
        self::assertSame('draw', $fight->challenger->result);
        self::assertSame($fight->endMs, $fight->resolvedMs);
        self::assertCount(4, $fight->volleys);
        $short = $this->fight();
        $short->challenger->leaseMs = self::NOW + 16000;
        $short->advance($this->rules, self::NOW + 300000);
        self::assertSame('disconnected', $short->challenger->result);
        self::assertSame([], $short->volleys);
    }

    public function testSailingPastTheLeashEndsAtTheSameInstantAcrossPollRates(): void
    {
        $fight = $this->fight();
        $npc = $fight->npc ?? self::fail('Missing patrol');
        $npc->origin = ['x' => self::X - 883, 'z' => self::Z];
        $fight->challenger->plan = $this->plan(7, new Pose(self::X, self::Z, M_PI_2, 5));
        $fight->pending[] = [self::NOW + 3600, -30, 4];
        $fight->challenger->leaseMs = self::NOW + 3700;
        $late = Duel::restore(11, $fight->record());
        foreach ([700, 1400, 2100, 2800, 3500, 4200] as $ms) {
            $fight->advance($this->rules, self::NOW + $ms);
        }
        $late->advance($this->rules, self::NOW + 4200);
        self::assertSame('escaped', $fight->challenger->result);
        self::assertSame($fight->resolvedMs, $late->resolvedMs);
        self::assertSame(self::NOW + 3400, $late->resolvedMs);
        self::assertSame(100, $late->challenger->hull);
        self::assertSame($fight->record(), $late->record());
    }

    public function testAnEscortReturningToShelterKeepsItsIdentityForOldShots(): void
    {
        $guard = new Duelist('Pilot', 'lateen-coaster', Refits::fourPounders(1), 6, 100,
            $this->plan(-32, $this->rules->data->spawn()), self::NOW + 255000);
        $fight = $this->fight(escort: $guard);
        $fight = Duel::restore(11, $fight->record());
        self::assertSame([-30], array_keys($fight->diversions()));
        $report = $fight->snapshot($this->rules, 7, self::NOW);
        self::assertTrue($report['npc']['escort']['withdrawn']);
        self::assertSame(-32, $report['npc']['escort']['id']);
        $fight->advance($this->rules, self::NOW + 40000);
        self::assertNotContains(-32, array_column($fight->volleys, 'actorId'));
    }

    public function testAProtectedCrossingPrecedesImpactsAndBothEscapeLimitsAreInclusive(): void
    {
        $fight = $this->fight();
        $npc = $fight->npc ?? self::fail('Missing patrol');
        $player = new Pose(self::X, self::Z, 0, 0);
        self::assertTrue($npc->clear($this->rules, $player, new Pose(self::X + 1100, self::Z, 0, 0)));
        self::assertFalse($npc->clear($this->rules, $player, new Pose(self::X + 1099, self::Z, 0, 0)));
        self::assertTrue($npc->clear($this->rules, new Pose(self::X + 900, self::Z, 0, 0), $player));
        $npc->origin = ['x' => -1102793, 'z' => -150914];
        $fight->challenger->plan = $this->plan(7, new Pose(-1102793, -150914, M_PI, 5));
        $fight->defender->plan = $this->plan(-30, new Pose(-1102793, -150409, M_PI, 1));
        $fight->challenger->survey($this->rules, self::NOW);
        $crossing = $fight->challenger->shelterMs ?? self::fail('No shelter found');
        self::assertGreaterThan(self::NOW, $crossing);
        $fight->pending[] = [$crossing, -30, 4];
        $fight->advance($this->rules, self::NOW + 40000);
        self::assertSame('sheltered', $fight->challenger->result);
        self::assertSame(100, $fight->challenger->hull);
        self::assertSame($crossing, $fight->resolvedMs);
    }
}
