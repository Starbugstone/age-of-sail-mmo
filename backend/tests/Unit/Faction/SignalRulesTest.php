<?php

declare(strict_types=1);

namespace App\Tests\Unit\Faction;

use App\Faction\SignalRequest;
use App\Faction\SignalRules;
use App\Market\MarketRefusal;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/** @phpstan-import-type Lane from Shipping */
final class SignalRulesTest extends TestCase
{
    private const DATA = __DIR__.'/../../../../shared/data';
    private const NOW = 1800000000000;
    private SignalRules $rules;

    protected function setUp(): void
    {
        $this->rules = new SignalRules(self::DATA);
    }

    public function testTheVeniceRosterMatchesTheSoloSchedule(): void
    {
        $fleet = new MerchantFleet(self::DATA, $this->createStub(Connection::class));
        /** @var array{routes: list<Lane>} $data */
        $data = json_decode((string) file_get_contents(self::DATA.'/world/mediterranean/shipping.json'), true, 32, JSON_THROW_ON_ERROR);
        $ship = $fleet->generated(229, 22, $data['routes'][229]);
        self::assertSame(29335, $ship['id']);
        self::assertSame('Gallows Raven of Venice', $ship['name']);
        self::assertSame('Pirates', $ship['faction']);
        self::assertSame('Raider', $ship['role']);
        self::assertSame('hero-merchant', $ship['hullId']);
        self::assertFalse($ship['trades']);
        $shipping = new Shipping(self::DATA, new ArrayAdapter(), $fleet);
        $patrol = $shipping->position($data['routes'][229], $ship, self::NOW);
        self::assertSame('On patrol', $patrol['destination']);
        self::assertSame('', $patrol['goods']);
        self::assertEqualsWithDelta(-237705.594, $patrol['x'], 0.001);
        self::assertEqualsWithDelta(831560.936, $patrol['z'], 0.001);
        self::assertSame(self::NOW - 223865, $patrol['startMs']);
        self::assertGreaterThan(0, $patrol['knots']);
        $pilot = $fleet->generated(229, 21, $data['routes'][229]);
        self::assertSame('Salt Lion of Venice', $pilot['name']);
        self::assertSame('Merchants', $pilot['faction']);
        self::assertSame('Harbour pilot', $pilot['role']);
        self::assertSame('lateen-coaster', $pilot['hullId']);
    }

    public function testCircuitsMatchSoloTraffic(): void
    {
        $fleet = new MerchantFleet(self::DATA, $this->createStub(Connection::class));
        $shipping = new Shipping(self::DATA, new ArrayAdapter(), $fleet);
        $lanes = $shipping->catalogue();
        /** @var list<array{route:int,slot:int,now:int,startMs:int,x:float,z:float,goods:string,destination:string,moving:bool}> $samples */
        $samples = json_decode((string) file_get_contents(self::DATA.'/world/mediterranean/circuit-parity.json'), true, flags: \JSON_THROW_ON_ERROR);
        foreach ($samples as $sample) {
            $lane = $lanes[$sample['route']];
            $ship = $fleet->generated($sample['route'], $sample['slot'], $lane);
            $pose = $shipping->position($lane, $ship, $sample['now']);
            self::assertSame($sample['destination'], $pose['destination']);
            self::assertSame($sample['goods'], $pose['goods']);
            self::assertSame($sample['startMs'], $pose['startMs']);
            self::assertSame($sample['moving'], $pose['knots'] > 0);
            self::assertEqualsWithDelta($sample['x'], $pose['x'], 0.001);
            self::assertEqualsWithDelta($sample['z'], $pose['z'], 0.001);
        }
    }

    public function testCrossingsMatchSoloTraffic(): void
    {
        $fleet = new MerchantFleet(self::DATA, $this->createStub(Connection::class));
        $shipping = new Shipping(self::DATA, new ArrayAdapter(), $fleet);
        $lanes = $shipping->catalogue();
        /** @var list<array{route:int,startMs:int,x:float,z:float,hullId:string,role:string,destination:string}> $samples */
        $samples = json_decode((string) file_get_contents(self::DATA.'/world/mediterranean/shipping-parity.json'), true, 32, JSON_THROW_ON_ERROR);
        foreach ($samples as $sample) {
            $lane = $lanes[$sample['route']];
            $ship = $fleet->generated($sample['route'], 0, $lane);
            $pose = $shipping->position($lane, $ship, self::NOW);
            self::assertSame($sample['hullId'], $ship['hullId']);
            self::assertSame($sample['role'], $ship['role']);
            self::assertSame($sample['destination'], $pose['destination']);
            self::assertSame($sample['startMs'], $pose['startMs']);
            self::assertEqualsWithDelta($sample['x'], $pose['x'], 0.001);
            self::assertEqualsWithDelta($sample['z'], $pose['z'], 0.001);
        }
    }

    public function testAccessFollowsStandingAndUnknownPoliciesDenyEntry(): void
    {
        foreach ([-100, -15, -14, 0, 14, 15, 100] as $score) {
            self::assertTrue($this->rules->admits('open', $score));
            self::assertSame($score <= -15, $this->rules->admits('piratesOnly', $score));
            self::assertSame($score >= 15, $this->rules->admits('merchantsOnly', $score));
            self::assertSame($score > -15, $this->rules->admits('notPirates', $score));
            self::assertSame($score < 15, $this->rules->admits('notMerchants', $score));
            self::assertFalse($this->rules->admits('unknown', $score));
        }
    }

    public function testOnlyTypedBoundedNpcOrdersAreValid(): void
    {
        $valid = ['commandId' => str_repeat('a', 16), 'epoch' => 1, 'targetId' => -12, 'action' => 'report', 'sequence' => 0];
        self::assertSame($valid, (new SignalRequest(...$valid))->order());
        foreach ([
            'commandId' => ['x', 'server:create', str_repeat('1', 65)], 'epoch' => [0, -1, 4294967296, '1'],
            'targetId' => [0, 7, -2000000001, -1.5, '-1', false], 'action' => [null, [], 'attack', 'REPORT'],
            'sequence' => ['0', -1, 1.5, true, 4294967296],
        ] as $field => $values) {
            foreach ($values as $bad) {
                self::assertNull((new SignalRequest(...[...$valid, $field => $bad]))->order());
            }
        }
    }

    public function testOutOfRangeWrongFlagAndPlayersAreRejected(): void
    {
        foreach ([[1, 30, 'warn'], [-4, 1500.01, 'warn'], [-4, NAN, 'warn'], [-4, 10, 'report'], [-4, 50, 'fake']] as [$target, $range, $action]) {
            try {
                $this->rules->signal(SignalRules::NEUTRAL, self::NOW, $target, 'Merchants', $range, $action);
                self::fail('An ineligible signal was accepted.');
            } catch (MarketRefusal $e) {
                self::assertContains($e->reason, ['out_of_range', 'invalid_signal']);
            }
        }
    }

    public function testStandingAndLoyaltyPremiumApplyToTheNextSignal(): void
    {
        foreach ([
            ['Pirates', 'report', -5, 10, 300],
            ['Merchants', 'menace', 0, -15, 300],
            ['Merchants', 'warn', 0, 10, 150],
            ['Pirates', 'inform', 0, -10, 150],
            ['Merchants', 'warn', 24, 34, 150],
            ['Merchants', 'warn', 25, 35, 500],
            ['Pirates', 'inform', -25, -35, 500],
            ['Pirates', 'inform', -99, -100, 500],
            ['Merchants', 'warn', 99, 100, 500],
        ] as [$faction, $action, $before, $after, $reward]) {
            $result = $this->rules->signal([...SignalRules::NEUTRAL, 'reputation' => $before], self::NOW, -3, $faction, 1500, $action);
            self::assertNotNull($result->receipt);
            self::assertSame($after, $result->receipt['reputation']);
            self::assertSame($after - $before, $result->receipt['change']);
            self::assertSame($reward, $result->purseDeltaMinor);
            self::assertSame($reward, $result->ledger[0]->delta);
            self::assertSame('signal:'.$action, $result->ledger[0]->counterparty);
        }
    }

    public function testTheSixRecentReceiptsCoverPerShipRecoveryAndTheDailyCapResetsAtUtcMidnight(): void
    {
        $now = self::NOW;
        $standing = [...SignalRules::NEUTRAL, 'sequence' => 7, 'paid' => 6, 'appliedAtMs' => $now, 'recent' => [
            ['targetId' => -5, 'appliedAtMs' => $now], ['targetId' => -4, 'appliedAtMs' => $now - 30000],
        ]];
        self::assertSame(6, $this->rules->historyLimit());
        foreach ([[-6, 29999], [-4, 149999], [-5, 179999]] as [$id, $elapsed]) {
            try {
                $this->rules->signal($standing, $now + $elapsed, $id, 'Merchants', 15, 'warn');
                self::fail('Cooldown bypassed.');
            } catch (MarketRefusal $e) {
                self::assertSame('signal_cooldown', $e->reason);
            }
        }
        $unpaid = $this->rules->signal($standing, $now + 150000, -4, 'Merchants', 15, 'warn');
        self::assertNotNull($unpaid->receipt);
        self::assertSame(10, $unpaid->receipt['reputation']);
        self::assertSame(6, $unpaid->receipt['paid']);
        self::assertSame(0, $unpaid->purseDeltaMinor);
        self::assertSame([], $unpaid->ledger);
        $tomorrow = (intdiv($now, 86400000) + 1) * 86400000;
        $paid = $this->rules->signal($standing, $tomorrow, -4, 'Merchants', 15, 'warn');
        self::assertNotNull($paid->receipt);
        self::assertSame(150, $paid->purseDeltaMinor);
        self::assertSame(1, $paid->receipt['paid']);
        $this->expectException(MarketRefusal::class);
        $this->rules->signal([...$standing, 'reputation' => 100], $now + 180000, -4, 'Merchants', 15, 'warn');
    }
}
