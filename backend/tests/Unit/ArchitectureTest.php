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

    /**
     * Expected arrivals count NPC traders only and never reveal a player's destination
     * (docs/economy.md#expected-arrivals), and the movement poll never builds or carries them.
     */
    public function testPortArrivalsNeverReadPlayerShipsAndStayOffTheMovementPoll(): void
    {
        $src = \dirname(__DIR__, 2).'/src';
        $code = (string) file_get_contents($src.'/Movement/PortArrivals.php');
        foreach (['movement_', 'captain', 'Voyage', 'MovementStore', 'Presence', 'Roster', 'Connection'] as $forbidden) {
            self::assertStringNotContainsStringIgnoringCase($forbidden, $code, 'PortArrivals must not read '.$forbidden);
        }
        foreach (['Movement/MovementService.php', 'Controller/Api/MovementController.php', 'Movement/Shipping.php'] as $file) {
            self::assertStringNotContainsString('PortArrivals', (string) file_get_contents($src.'/'.$file), $file);
        }
    }
}
