<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\Tuning;
use PHPUnit\Framework\TestCase;

final class VoyageTuningTest extends TestCase
{
    public function testOwnerAndRosterHaveSeparateStepBudgets(): void
    {
        $tuning = MovementFixtures::data()->tuning();
        self::assertSame(30_000, $tuning->voyageStepMs);
        self::assertGreaterThan(0, $tuning->voyageMaxStepsPerEval);
        self::assertLessThan($tuning->voyageMaxStepsPerEval, $tuning->voyageRosterStepsPerSync);
    }

    public function testRejectsAnOwnerBudgetThatCannotAdvance(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        new Tuning(30000, 12000, 50000, 20000, 3000, 15, 0.25, 1000, 20, 150, 3000, 64, voyageMaxStepsPerEval: 0);
    }

    public function testRejectsAStepLongerThanAPlanSegment(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        new Tuning(30000, 12000, 50000, 20000, 3000, 15, 0.25, 1000, 20, 150, 3000, 64, 30001);
    }
}
