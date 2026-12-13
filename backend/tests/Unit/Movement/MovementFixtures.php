<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\MovementData;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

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
        return new MovementData(self::sharedDataDir(), new ArrayAdapter());
    }
}
