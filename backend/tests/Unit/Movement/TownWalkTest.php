<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Captain\CaptainCatalog;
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

    public function testAcceptsTheSeteTavernRouteButRejectsCuttingThroughBuildingsAndTheFountain(): void
    {
        $port = 'gn-2974733';
        $tavern = ['x' => -26.25, 'z' => 20.375];
        $path = [['x' => -18.75, 'z' => 8.75], ['x' => -21.5, 'z' => 14.5], $tavern];
        self::assertSame($tavern['z'], $this->visit($port, $path)['z']);
        self::assertSame(-3.6, $this->visit($port, [$tavern])['z']);
        self::assertSame(-3.6, $this->visit($port, [['x' => -6, 'z' => 5]])['z']);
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
