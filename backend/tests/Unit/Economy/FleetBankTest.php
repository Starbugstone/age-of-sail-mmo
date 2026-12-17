<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy;

use App\Economy\Effects;
use App\Economy\FleetBank;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;

final class FleetBankTest extends TestCase
{
    public function testFeeRoundsUpInMinorUnits(): void
    {
        $bank = new FleetBank($this->createStub(Connection::class), \dirname(__DIR__, 4).'/shared/data');
        foreach ([1 => 1, 99 => 1, 100 => 1, 101 => 2, Effects::MAX_BALANCE => 10000000000] as $amount => $fee) {
            self::assertSame($fee, $bank->fee($amount));
        }
    }

    public function testCommissionCostGrowsWithEachCaptainAndThenHolds(): void
    {
        $bank = new FleetBank($this->createStub(Connection::class), \dirname(__DIR__, 4).'/shared/data');
        $costs = array_map($bank->costFor(...), [0, 1, 2, 3, 4, 5, 9]);
        self::assertSame([0, 50000, 100000, 200000, 350000, 600000, 600000], $costs);
    }
}
