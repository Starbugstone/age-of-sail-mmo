<?php

declare(strict_types=1);

namespace App\Tests\Unit\Company;

use App\Company\CompanyState;
use App\Company\Officers;
use App\Tests\Unit\Movement\MovementFixtures;
use App\World\WorldMap;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/**
 * Solo voyages keep officers with their own copy of the rules
 * (frontend/apps/ocean-lab/src/atlas/company/companyRules.ts). Both pin the same fixture.
 */
final class CompanyParityTest extends TestCase
{
    /** @var array<string,mixed> */
    private array $fixture;
    private Officers $officers;
    /** @var array<string,array{rank:int,pos:array{x:float|int,z:float|int},...}> */
    private array $ports;

    protected function setUp(): void
    {
        $dir = MovementFixtures::sharedDataDir();
        $this->fixture = json_decode((string) file_get_contents($dir.'/captain/company-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
        $this->officers = new Officers($dir);
        $this->ports = (new WorldMap($dir, new ArrayAdapter()))->settlements();
    }

    public function testTheSameStepsReachTheSameState(): void
    {
        $company = new CompanyState();
        foreach ($this->fixture['played'] as $i => $played) {
            $step = $played['step'];
            $label = $i.' '.json_encode($step, \JSON_THROW_ON_ERROR);
            $refused = $paid = null;
            try {
                [$company, $paid] = $this->play($company, $step);
            } catch (\DomainException $e) {
                $refused = $e->getMessage();
            }
            self::assertSame($played['refused'] ?? null, $refused, $label);
            self::assertSame($played['paid'] ?? null, $paid, $label);
            self::assertEquals($played['state'], $company->toArray(), $label);
            self::assertEquals($played['reads'], $this->reads($company), $label);
        }
    }

    public function testTheSameHullIsSailed(): void
    {
        $data = MovementFixtures::data();
        foreach ($this->fixture['hulls'] as ['hands' => $hands, 'hull' => $expected, 'places' => $places, 'creatures' => $creatures]) {
            $flags = $hands << 10;
            $hull = $data->hull('hero-merchant', $flags) ?? self::fail('No hull.');
            foreach ([$hull->accelTimeSec, $hull->maxYawRateRadS, ...$hull->polarSpeedFactor] as $i => $value) {
                self::assertEqualsWithDelta($expected[$i], $value, 1e-12, $hands.' '.$i);
            }
            self::assertSame($hands, Officers::hands($flags));
            self::assertSame($places, [$this->officers->placesPercent($flags, false), $this->officers->placesPercent($flags, true)]);
            self::assertSame($creatures, [$this->officers->creaturesPercent($flags, 6), $this->officers->creaturesPercent($flags, 6.1)]);
        }
        foreach ($this->fixture['totals'] as [$total, $bought, $sold]) {
            self::assertSame($bought, Officers::haggled($total, true, ['buy' => 3]));
            self::assertSame($sold, Officers::haggled($total, false, ['sell' => 4]));
        }
    }

    public function testTheGunnerAndTheCarpenterWorkOnTheServerOnly(): void
    {
        $crew = new CompanyState(crew: ['gunner', 'carpenter'], xp: ['gunner' => 0, 'carpenter' => 0]);
        self::assertSame(1000, $this->officers->toll($crew, 0, 1000), 'No guns, no respect.');
        self::assertSame(750, $this->officers->toll($crew, 1, 1000));
        self::assertSame(600, $this->officers->toll($crew->with(['forks' => ['gunner' => 0]]), 1, 1000));
        self::assertSame(750, $this->officers->toll($crew->with(['forks' => ['gunner' => 1]]), 0, 1000));
        self::assertSame(60, $this->officers->repairPrice($crew, 100));
        self::assertSame(30, $this->officers->repairPrice($crew->with(['forks' => ['carpenter' => 1]]), 100));
        self::assertSame(100, $this->officers->repairPrice($crew->with(['unpaid' => true]), 100));
        self::assertTrue(Officers::aboard($crew, 'gunner'));
        self::assertFalse(Officers::aboard($crew, 'cook'));
        self::assertFalse(Officers::aboard($crew->with(['unpaid' => true]), 'gunner'));
    }

    public function testTheStateSurvivesTheRow(): void
    {
        $empty = json_encode(new CompanyState(), \JSON_THROW_ON_ERROR);
        self::assertStringContainsString('"xp":{}', $empty);
        self::assertStringContainsString('"forks":{}', $empty);
        foreach ($this->fixture['played'] as ['state' => $state]) {
            $company = CompanyState::read(json_encode($state, \JSON_THROW_ON_ERROR));
            self::assertEquals($company, CompanyState::read(json_encode($company, \JSON_THROW_ON_ERROR)));
        }
        self::assertEquals(new CompanyState(), CompanyState::read(null));
    }

    /**
     * @param array<string,mixed> $step
     *
     * @return array{CompanyState,int|null}
     */
    private function play(CompanyState $company, array $step): array
    {
        return match ($step['do']) {
            'hire' => [$this->officers->hire($company, $step['id'], $step['port'], $this->ports[$step['port']]['rank'], $step['renown'], 7), null],
            'release' => [$this->officers->release($company, $step['id']), null],
            'fork' => [$this->officers->specialise($company, $step['id'], $step['fork']), null],
            'pay' => [$company->with(['owed' => 0, 'unpaid' => false]), null],
            'dock' => $this->officers->payday($company, $step['port'], $step['metres'], $step['finds'], $step['food'], $step['purse']),
            'carry' => [$company->carrying($step['traits']), null],
            'worked' => [$this->officers->worked($company, $step['command'], $step, $step['rank']), null],
            default => self::fail('Unknown step.'),
        };
    }

    /** @return array<string,mixed> */
    private function reads(CompanyState $company): array
    {
        $officers = $this->officers;

        return [
            'hands' => array_map(static fn (int $load): int => Officers::hands($officers->flags($company, $load)), [0, 850, 851]),
            'spaceKg' => $officers->spaceKg($company),
            'levels' => array_map(static fn (string $id): int => $officers->level($company, $id), $company->crew),
            'haggle' => array_map(static fn (array $at): ?array => $officers->haggleAt($company, ...$at) ?: null, [[0, 1], [0, 3], [1, 4], [3, 3]]),
            'offshore' => array_map(static fn (int $guns): int => $officers->haggleOffshore($company, $guns)['sell'] ?? 0, [0, 2, 3]),
            'haul' => array_map(static fn (int $units): int => $officers->haul($company, $units), [2, 5, 6, 9, 24]),
            'wages' => array_map(static fn (bool $food): int => $officers->wages($company, 185200, $food), [true, false]),
            'fees' => array_map(static fn (string $id): int => $officers->signFee($company, $id), array_slice(array_keys($officers->all), 0, 3)),
            'letters' => $officers->letters($company, 'gn-3164603', $company->port, $this->ports, $this->fixture['now']),
        ];
    }
}
