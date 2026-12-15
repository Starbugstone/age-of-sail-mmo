<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\Plan;
use App\Movement\Wind;
use PHPUnit\Framework\TestCase;

final class PlanWindSkyTest extends TestCase
{
    public function testAStoredPlanKeepsTheSkyItStartedWith(): void
    {
        $wind = new Wind(7, 240.0, 18.0, 'breeze', 0, 'met-norway', false, 0.82, 1.4);
        $plan = Plan::fromArray($this->plan($wind->toArray()));

        self::assertSame(0.82, $plan->wind['cloud'] ?? null);
        self::assertSame(1.4, $plan->wind['rain'] ?? null);
        self::assertSame($plan->toArray(), Plan::fromArray($plan->toArray())->toArray());
    }

    public function testAPlanWithoutACloudReadingHasNoSky(): void
    {
        $plan = Plan::fromArray($this->plan((new Wind(7, 240.0, 18.0, 'breeze', 0, 'fallback', true, null, 2.0))->toArray()));

        self::assertArrayNotHasKey('cloud', $plan->wind);
        self::assertArrayNotHasKey('rain', $plan->wind, 'Rain alone does not replace the preset sky.');
    }

    /**
     * @param array<string, mixed> $wind
     *
     * @return array<string, mixed>
     */
    private function plan(array $wind): array
    {
        return [
            'v' => Plan::VERSION, 'actorId' => 1, 'sceneId' => 'sea:mediterranean', 'epoch' => 1, 'rev' => 1, 't0' => 0,
            'start' => ['x' => 0.0, 'z' => 0.0, 'h' => 0.0, 'v' => 0.0], 'legs' => [], 'endMs' => 0, 'end' => Plan::ARRIVED,
            'wind' => $wind, 'intent' => ['seq' => 0, 'headingDeg' => 0.0, 'sails' => 'furled', 'rowing' => false],
        ];
    }
}
