<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\MovementData;

/** The real shared/data files, read without the kernel. */
final class MovementFixtures
{
    /** A UTC cycle start of the lab forecast (1080 s period): 2026-12-13 12:00:00 UTC. */
    public const T0 = 1797163200000;

    public static function sharedDataDir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    public static function data(): MovementData
    {
        return new MovementData(self::sharedDataDir());
    }

    /** @return array{x:int,z:int,depthM:int} */
    public static function reef(string $port, int $ms): array
    {
        /** @var array<string, non-empty-list<array{x:int,z:int,depthM:int}>> $banks */
        $banks = json_decode((string) file_get_contents(self::sharedDataDir().'/world/mediterranean/banks.json'), true, 32, \JSON_THROW_ON_ERROR);
        $spots = $banks[$port];

        return $spots[intdiv($ms, 86400000) % \count($spots)];
    }
}
