<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Captain\CaptainCatalog;
use App\Movement\TownDistrict;
use App\Movement\TownWalk;
use PHPUnit\Framework\TestCase;

final class TownWalkTest extends TestCase
{
    private const LOOK = ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Juniper', 'sash' => 'Gold', 'hat' => true, 'beard' => false, 'queue' => true];

    private TownWalk $walk;

    protected function setUp(): void
    {
        $path = MovementFixtures::sharedDataDir();
        $this->walk = new TownWalk($path, new CaptainCatalog($path));
    }

    /** @param list<array{x: float,z: float}> $path
     * @return array<string,mixed>
     */
    private function visit(string $port, array $path, int $duration = 10000): array
    {
        $order = ['port' => $port, 'look' => self::LOOK, 'heading' => 0, 'path' => $path];
        $result = $this->walk->advance($this->walk->dock($port, 0), $order, $duration);
        self::assertNotNull($result);

        return $result;
    }

    public function testTheStreetFromTheBerthInVeniceCrossesTheCoveredMarketInSete(): void
    {
        $direct = [['x' => 0, 'z' => 20]];
        self::assertEqualsWithDelta(20, $this->visit('gn-3164603', $direct)['z'], 0.0001);
        self::assertEqualsWithDelta(-3.6, $this->visit('gn-2974733', $direct)['z'], 0.0001);
        self::assertEqualsWithDelta(1.2, $this->visit('gn-3164603', $direct, 1000)['z'], 0.0001);
    }

    public function testAllWallsAndObstaclesMatchTheClientToTheMillimetre(): void
    {
        $dir = MovementFixtures::sharedDataDir();
        /** @var array{towns: list<array{id:string}>} $atlas */
        $atlas = json_decode((string) file_get_contents($dir.'/world/mediterranean/atlas.json'), true, 16, JSON_THROW_ON_ERROR);
        /** @var array{towns:int,millimetresSha256:string} $expected */
        $expected = json_decode((string) file_get_contents($dir.'/captain/district-parity.json'), true, 4, JSON_THROW_ON_ERROR);
        $ids = array_column($atlas['towns'], 'id');
        self::assertCount($expected['towns'], $ids);
        sort($ids, SORT_STRING);
        $hash = hash_init('sha256');
        $mm = static fn (array $row): array => array_map(static fn (float $m): int => (int) round($m * 1000), $row);
        foreach ($ids as $port) {
            $district = TownDistrict::forPort($dir, $port);
            $walls = array_map($mm, $district->walls);
            $circles = array_map($mm, $district->circles);
            sort($circles);
            hash_update($hash, json_encode([$port, $walls, $circles], JSON_THROW_ON_ERROR)."\n");
        }
        self::assertSame($expected['millimetresSha256'], hash_final($hash));
    }

    public function testVeniceCanBeCrossedAtEitherBridgeAndResumesAtTheBerthAfterFlooding(): void
    {
        $port = 'gn-3164603';
        foreach ([3, 17] as $z) {
            $cross = [['x' => 0, 'z' => $z], ['x' => 12, 'z' => $z]];
            self::assertSame(12.0, $this->visit($port, $cross)['x']);
        }
        $old = $this->walk->dock($port, 0);
        $old['x'] = 7;
        $order = ['port' => $port, 'look' => self::LOOK, 'heading' => 0, 'path' => [['x' => 12, 'z' => 3]]];
        $resumed = $this->walk->advance($old, $order, 10000);
        self::assertNotNull($resumed);
        self::assertEquals(0, $resumed['x']);
        self::assertSame(-3.6, $resumed['z']);
    }

    public function testTheCanalTheStairAndTheGateHaveDifferentWalkingConstraints(): void
    {
        $quay = [['x' => 0, 'z' => 0], ['x' => 12, 'z' => 0]];
        $stair = [['x' => 0, 'z' => 11], ['x' => 6, 'z' => 11]];
        $gate = [['x' => 0, 'z' => 24], ['x' => 7, 'z' => 24]];
        foreach (['gn-3164603', 'gn-3176219', 'gn-3201047'] as $port) {
            self::assertEquals('gn-3164603' === $port ? 0 : 12, $this->visit($port, $quay)['x']);
            self::assertEquals('gn-3176219' === $port ? 6 : 0, $this->visit($port, $stair)['x']);
            self::assertEquals('gn-3201047' === $port ? 7 : 0, $this->visit($port, $gate)['x']);
        }
    }

    public function testAcceptsTheSeteTavernRouteButRejectsCuttingThroughBuildingsAndTheFountain(): void
    {
        $port = 'gn-2974733';
        $tavern = ['x' => -26.25, 'z' => 20.375];
        $path = [['x' => -18.75, 'z' => 8.75], ['x' => -21.5, 'z' => 14.5], $tavern];
        self::assertSame($tavern['z'], $this->visit($port, $path)['z']);
        self::assertSame(-3.6, $this->visit($port, [$tavern])['z']);
        self::assertSame(-3.6, $this->visit($port, [['x' => -6, 'z' => 5]])['z']);
    }

    public function testGoingBackAboardEndsTheWalkAndKeepsTheBerth(): void
    {
        $port = 'gn-2974733';
        $ashore = $this->visit($port, [['x' => -18.75, 'z' => 8.75]]);
        $aboard = $this->walk->advance($ashore, null, 20000);
        self::assertSame($this->walk->dock($port, 20000), $aboard);
        self::assertSame($aboard, $this->walk->advance($aboard, null, 30000));
        self::assertNull($this->walk->advance(null, null, 30000));
    }

    public function testServerChoosesTheDockedPlanAndRecoversVisitsInARebuiltBlock(): void
    {
        $old = $this->walk->dock('gn-2974733', 0);
        $order = ['port' => 'gn-3164603', 'look' => self::LOOK, 'heading' => 1, 'path' => [['x' => 0, 'z' => 20]]];
        self::assertNull($this->walk->advance($old, $order, 10000));
        $order['port'] = $old['port'];
        $old['z'] = 15;
        $resumed = $this->walk->advance($old, $order, 10000);
        self::assertNotNull($resumed);
        self::assertSame(-3.6, $resumed['z']);
        self::assertSame('gn-2974733', $resumed['port']);
    }
}
