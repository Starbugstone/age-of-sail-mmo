<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Contracts\Cache\CacheInterface;

/** Mirror atlas/encounters.ts. Policy follows the captain, even when a patrol straddles the boundary. */
final class ChallengeWaters
{
    private readonly float $portM;
    private readonly float $shoreM;

    private ?Pose $last = null;
    private bool $allowed = false;
    /** @var array<string,list<array{float,float}>>|null */
    private ?array $grid = null;

    public function __construct(private readonly string $sharedDataDir, private readonly MovementData $data, private readonly CacheInterface $cache)
    {
        $terms = Json::decode((string) file_get_contents($sharedDataDir.'/economy/factions.json'));
        $this->portM = 1000 * Json::float($terms['challengeMinPortKm']);
        $this->shoreM = Json::float($terms['challengeMinShoreM']);
    }

    public function allows(Pose $pose): bool
    {
        // Offline clearance and toll selection share a roster and its immutable observer.
        if ($this->last !== $pose) {
            $this->allowed = $this->allowsWithin($pose, 0);
            $this->last = $pose;
        }

        return $this->allowed;
    }

    /** A whole short plan inside this disc needs no per-second coastal queries. */
    public function allowsWithin(Pose $pose, float $reach): bool
    {
        $x = $pose->x;
        $z = $pose->z;
        $grid = $this->grid ??= $this->ports();
        $col = (int) floor($x / $this->portM);
        $row = (int) floor($z / $this->portM);
        $ring = (int) ceil(($this->portM + $reach) / $this->portM);
        for ($i = $col - $ring; $i <= $col + $ring; ++$i) {
            for ($j = $row - $ring; $j <= $row + $ring; ++$j) {
                foreach ($grid[$i.','.$j] ?? [] as [$px, $pz]) {
                    if (($x - $px) ** 2 + ($z - $pz) ** 2 <= ($this->portM + $reach) ** 2) {
                        return false;
                    }
                }
            }
        }
        $coast = $this->data->coastGuard();

        return $coast->edgeRoom($x, $z) >= $reach
            && $coast->clearance($x, $z, $this->shoreM + $reach + 1) > $this->shoreM + $reach
            && null === $coast->check($x, $z);
    }

    /** One cell spans the port exclusion radius, so a point test touches nine cells.
     * @return array<string,list<array{float,float}>>
     */
    private function ports(): array
    {
        $path = $this->sharedDataDir.'/world/mediterranean/atlas.json';

        return $this->cache->get('challenge_ports_'.md5($path.filemtime($path).':'.$this->portM), function () use ($path) {
            /** @var array{towns:list<array{approach:array{x:int,z:int},landing:array{x:int,z:int}}>} $atlas */
            $atlas = Json::decode((string) file_get_contents($path));
            $grid = [];
            foreach ($atlas['towns'] as $town) {
                $a = $town['approach'];
                $b = $town['landing'];
                foreach ([[$a['x'], $a['z']], [($a['x'] + $b['x']) / 2, ($a['z'] + $b['z']) / 2]] as [$x, $z]) {
                    $grid[floor($x / $this->portM).','.floor($z / $this->portM)][] = [$x, $z];
                }
            }

            return $grid;
        });
    }
}
