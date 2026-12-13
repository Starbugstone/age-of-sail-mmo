<?php

declare(strict_types=1);

namespace App\Tests\Unit;

use App\Presence\PresenceReport;
use App\Presence\PresenceRules;
use App\World\WorldMap;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

final class PresenceRulesTest extends TestCase
{
    private static function rules(): PresenceRules
    {
        return new PresenceRules(new WorldMap(\dirname(__DIR__, 3).'/shared/data', new ArrayAdapter()));
    }

    /** @return iterable<string, array{PresenceReport, string|null}> */
    public static function reports(): iterable
    {
        yield 'sea, inside' => [new PresenceReport('sea:lab-region', 125, -52), null];
        yield 'sea, corner' => [new PresenceReport('sea:lab-region', -4000, 4000), null];
        yield 'sea, outside' => [new PresenceReport('sea:lab-region', 4000.5, 0), 'position_out_of_bounds'];
        yield 'other region' => [new PresenceReport('sea:atlantic', 0, 0), 'scene_unknown'];
        yield 'port' => [new PresenceReport('port:torre-grigia', 10, -20), null];
        yield 'unknown port' => [new PresenceReport('port:genoa', 0, 0), 'scene_unknown'];
        yield 'port, far' => [new PresenceReport('port:velastra', 2500, 0), 'position_out_of_bounds'];
        yield 'not finite' => [new PresenceReport('sea:lab-region', \NAN, 0), 'position_invalid'];
    }

    #[DataProvider('reports')]
    public function testCheck(PresenceReport $report, ?string $expected): void
    {
        self::assertSame($expected, self::rules()->check($report));
    }

    public function testPlausibleMoveScalesWithTimeAndScene(): void
    {
        self::assertTrue(PresenceRules::isPlausibleMove('sea:lab-region', 0, 0, 230, 0, 3000));
        self::assertFalse(PresenceRules::isPlausibleMove('sea:lab-region', 0, 0, 231, 0, 3000));
        self::assertTrue(PresenceRules::isPlausibleMove('port:velastra', 0, 0, 0, 95, 3000));
        self::assertFalse(PresenceRules::isPlausibleMove('port:velastra', 0, 0, 0, 96, 3000));
        self::assertTrue(PresenceRules::isPlausibleMove('sea:lab-region', 0, 0, 50, 0, -10), 'A clock step back still allows the tolerance.');
    }

    public function testHeadingNormalisation(): void
    {
        self::assertSame(10.0, PresenceRules::normalizeHeading(370));
        self::assertSame(350.0, PresenceRules::normalizeHeading(-10));
        self::assertSame(0.0, PresenceRules::normalizeHeading(360));
    }
}
