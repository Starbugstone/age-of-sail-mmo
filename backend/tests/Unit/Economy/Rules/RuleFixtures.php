<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\EconomyCatalogue;
use App\Economy\Rules\EconomyCatalogueLoader;

final class RuleFixtures
{
    private static ?EconomyCatalogue $catalogue = null;

    public static function sharedDataDir(): string
    {
        return \dirname(__DIR__, 5).'/shared/data';
    }

    public static function catalogue(): EconomyCatalogue
    {
        return self::$catalogue ??= (new EconomyCatalogueLoader(self::sharedDataDir()))->load();
    }
}
