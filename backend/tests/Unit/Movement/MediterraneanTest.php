<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use PHPUnit\Framework\TestCase;

final class MediterraneanTest extends TestCase
{
    public function testTheSpawnAndEveryShoreCrossingUseTheServerCoastline(): void
    {
        $path = \dirname(__DIR__, 4).'/shared/data/world/mediterranean/';
        $read = static fn (string $file): mixed => json_decode((string) file_get_contents($path.$file), true, 32, \JSON_THROW_ON_ERROR);
        /** @var array{bounds: array{minX: int, maxX: int, minZ: int, maxZ: int}, spawn: array{pos: array{x:int,z:int}}, chart: string} $manifest */
        $manifest = $read('manifest.json');
        /** @var array{coastlines:list<non-empty-list<array{x:int,z:int}>>} $chart */
        $chart = $read($manifest['chart']);
        $rings = [];
        foreach ($chart['coastlines'] as $ring) {
            self::assertSame($ring[0], $ring[array_key_last($ring)]);
            $rings[] = array_map(static fn (array $p): array => [(float) $p['x'], (float) $p['z']], $ring);
        }
        $guard = new CoastGuard($rings, $manifest['bounds'], 0);
        $pos = $manifest['spawn']['pos'];
        self::assertNull($guard->check($pos['x'], $pos['z']));
        /** @var array<string,list<array{id:string,landing:array{x:int,z:int},approach:array{x:int,z:int}}>> $atlas */
        $atlas = $read('atlas.json');
        $places = array_merge($atlas['towns'], $atlas['sites']);
        self::assertCount(\count($places), array_unique(array_column($places, 'id')));
        foreach ($places as $place) {
            self::assertSame(CoastGuard::COAST, $guard->check($place['landing']['x'], $place['landing']['z']), $place['id']);
            self::assertNull($guard->check($place['approach']['x'], $place['approach']['z']), $place['id']);
        }
    }
}
