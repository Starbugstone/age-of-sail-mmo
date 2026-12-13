<?php

declare(strict_types=1);

namespace App\Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Presence reports are client observations for the admin view; no gameplay rule may read them
 * (docs/decisions.md). Captain and economy code also stays free of HTTP types.
 */
final class ArchitectureTest extends TestCase
{
    public function testCaptainAndEconomyNeverReadPresenceOrHttp(): void
    {
        $files = 0;
        foreach (['Captain', 'Economy'] as $dir) {
            $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(\dirname(__DIR__, 2).'/src/'.$dir, \FilesystemIterator::SKIP_DOTS));
            foreach ($it as $file) {
                if (!$file instanceof \SplFileInfo || 'php' !== $file->getExtension()) {
                    continue;
                }
                ++$files;
                $code = (string) file_get_contents($file->getPathname());
                self::assertStringNotContainsString('App\\Presence', $code, $file->getPathname());
                self::assertStringNotContainsStringIgnoringCase('player_presence', $code, $file->getPathname());
                self::assertStringNotContainsString('Symfony\\Component\\HttpFoundation', $code, $file->getPathname());
                self::assertStringNotContainsString('App\\Http\\', $code, $file->getPathname());
            }
        }
        self::assertGreaterThan(10, $files);
    }
}
