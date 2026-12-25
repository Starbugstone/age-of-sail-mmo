<?php

declare(strict_types=1);

namespace App\Tests;

use App\Kernel;
use App\World\SharedData;

/**
 * Reads the game data in its compiled form, as the production web server does. Every request of a
 * functional test boots a fresh kernel, and decoding the same JSON each time took most of the suite.
 */
final class TestKernel extends Kernel
{
    public function boot(): void
    {
        parent::boot();
        // Without OPcache the JSON is quicker to read, so a plain `vendor/bin/phpunit` keeps doing that.
        if (filter_var(\ini_get('opcache.enable_cli'), \FILTER_VALIDATE_BOOL)) {
            SharedData::compileInto($this->getCacheDir().'/shared-data');
        }
    }

    public function shutdown(): void
    {
        parent::shutdown();
        SharedData::compileInto(null);
    }

    /** The container `bin/console cache:warmup` has already built for App\Kernel. */
    protected function getContainerClass(): string
    {
        return str_replace('App_Tests_TestKernel', 'App_Kernel', parent::getContainerClass());
    }
}
