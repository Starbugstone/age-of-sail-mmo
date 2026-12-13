<?php

declare(strict_types=1);

namespace App\Tests\Unit\Captain;

use App\Captain\CaptainCatalog;
use App\Tests\Captains;
use PHPUnit\Framework\TestCase;

final class CaptainCatalogTest extends TestCase
{
    public function testReadsTheSharedDefinitions(): void
    {
        $c = Captains::catalog();
        self::assertSame(30000, $c->startingPurseMinor());
        self::assertSame('hero-merchant', $c->starterHull());
        self::assertSame(120000, $c->hull('hero-merchant')['cargoCapacityKg'] ?? null);
        self::assertNull($c->hull('galleon'));
        self::assertSame(5500, $c->itemPrice('sweeps'));
        self::assertSame(0, $c->itemPrice('hero-merchant'));
        self::assertSame(60, $c->commodity('olive-oil')['unitMassKg'] ?? null);
        self::assertSame(['buy' => 180, 'sell' => 160], $c->price('velastra', 'olive-oil'));
        self::assertSame(18, $c->entrepotSlots());
        self::assertSame(['velastra', 'torre-grigia'], $c->settlementIds());
        self::assertSame(['x' => 0.0, 'z' => -1470.0], $c->spawn());
        self::assertSame(42.0, $c->passageSpeedCapMs());
        self::assertSame(['Porcelain', 'Honey', 'Bronze', 'Umber', 'Ebony'], $c->palette()['skin']);
        self::assertSame(['hat', 'beard', 'queue'], $c->lookToggles());
        self::assertSame(40 * 60 + 10 * 50, $c->holdMassKg(['olive-oil' => 40, 'salt' => 10]));
    }

    public function testRulesVersionHashesEveryRulesFileInPathOrder(): void
    {
        $c = Captains::catalog();
        $dir = \dirname(__DIR__, 3).'/../shared/data';
        self::assertContains('ships/lateen-coaster.json', $c->rulesFiles());
        self::assertSame($c->rulesFiles(), (static function (array $f): array {
            sort($f, \SORT_STRING);

            return $f;
        })($c->rulesFiles()));
        $joined = '';
        foreach ($c->rulesFiles() as $f) {
            $joined .= $f."\n".hash_file('sha256', $dir.'/'.$f)."\n";
        }
        self::assertMatchesRegularExpression('/^[0-9a-f]{12}$/D', $c->rulesVersion());
        self::assertSame(substr(hash('sha256', $joined), 0, 12), $c->rulesVersion());
    }

    public function testRulesVersionChangesWithTheData(): void
    {
        $tmp = sys_get_temp_dir().'/aos-catalog-'.bin2hex(random_bytes(4));
        $src = \dirname(__DIR__, 3).'/../shared/data';
        $files = [...Captains::catalog()->rulesFiles(), 'world/lab-region/manifest.json'];
        foreach ($files as $f) {
            @mkdir(\dirname($tmp.'/'.$f), 0o777, true);
            copy($src.'/'.$f, $tmp.'/'.$f);
        }
        try {
            $before = (new CaptainCatalog($tmp))->rulesVersion();
            self::assertSame(Captains::catalog()->rulesVersion(), $before);
            file_put_contents($tmp.'/economy/lab-trade.json', str_replace('"startingPurseMinor": 30000', '"startingPurseMinor": 30001', (string) file_get_contents($tmp.'/economy/lab-trade.json')));
            $after = new CaptainCatalog($tmp);
            self::assertNotSame($before, $after->rulesVersion());
            self::assertSame(30001, $after->startingPurseMinor());
        } finally {
            foreach ($files as $f) {
                @unlink($tmp.'/'.$f);
            }
        }
    }

    public function testMalformedDataFailsLoudly(): void
    {
        $this->expectException(\RuntimeException::class);
        (new CaptainCatalog('/nonexistent'))->startingPurseMinor();
    }
}
