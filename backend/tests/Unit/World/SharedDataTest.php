<?php

declare(strict_types=1);

namespace App\Tests\Unit\World;

use App\Movement\MovementData;
use App\Movement\MovementStore;
use App\World\SharedData;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Filesystem\Filesystem;

final class SharedDataTest extends TestCase
{
    private string $dir;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir().'/shared-data-'.bin2hex(random_bytes(6));
        mkdir($this->dir);
        file_put_contents($this->dir.'/source.json', '{"wind":[1,2.5,"n\'e"],"calm":null}');
    }

    protected function tearDown(): void
    {
        SharedData::compileInto(null);
        (new Filesystem())->remove($this->dir);
    }

    public function testTheCompiledFormEqualsTheSourceAndFollowsItsChanges(): void
    {
        $source = $this->dir.'/source.json';
        $plain = SharedData::json($source);
        SharedData::compileInto($this->dir.'/cache');
        self::assertSame($plain, SharedData::json($source), 'Built on a cold cache.');
        $files = glob($this->dir.'/cache/*.php') ?: [];
        self::assertCount(1, $files);
        self::assertSame($plain, SharedData::json($source), 'Read back.');
        $compiled = (string) file_get_contents($files[0]);
        file_put_contents($files[0], '<?php return 1;');
        if (\function_exists('opcache_invalidate')) {
            // tests/parallel.sh runs with OPcache, which would answer with the form it holds.
            opcache_invalidate($files[0], true);
        }
        self::assertSame($plain, SharedData::json($source), 'A damaged file is built again.');
        self::assertStringEqualsFile($files[0], $compiled, 'The damaged file is replaced.');
        file_put_contents($source, '{"wind":[]}');
        clearstatcache();
        self::assertSame(['wind' => []], SharedData::json($source), 'A changed source is never served old.');
    }

    public function testAFolderThatCannotBeWrittenOnlyCostsTheDecoding(): void
    {
        file_put_contents($this->dir.'/cache', 'a file, not a folder');
        SharedData::compileInto($this->dir.'/cache');
        self::assertSame(null, SharedData::json($this->dir.'/source.json')['calm']);
        $this->expectException(\RuntimeException::class);
        SharedData::json($this->dir.'/missing.json');
    }

    /** The database leaves out plans that start further away: no hull may cover that much in one. */
    public function testNoShipOutrunsTheReachOfItsPlan(): void
    {
        $shared = \dirname(__DIR__, 4).'/shared/data';
        $data = new MovementData($shared);
        $tuning = $data->tuning();
        $hulls = array_filter(array_map(static fn (string $file) => $data->hull(basename($file, '.json')), glob($shared.'/ships/*.json') ?: []));
        self::assertNotEmpty($hulls);
        foreach ($hulls as $hull) {
            self::assertLessThan(MovementStore::PLAN_REACH_M, $data->voyage()->groundScale * $hull->maxSpeedMs * ($tuning->segmentMaxMs + $tuning->leaseMs) / 1000);
        }
    }
}
