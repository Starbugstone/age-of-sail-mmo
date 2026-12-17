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
            $this->allowed = $this->isolated($pose->x, $pose->z);
            $this->last = $pose;
        }

        return $this->allowed;
    }

    private function isolated(float $x, float $z): bool
    {
        $grid = $this->ports();
        $col = (int) floor($x / $this->portM);
        $row = (int) floor($z / $this->portM);
        for ($i = $col - 1; $i <= $col + 1; ++$i) {
            for ($j = $row - 1; $j <= $row + 1; ++$j) {
                foreach ($grid[$i.','.$j] ?? [] as [$px, $pz]) {
                    if (($x - $px) ** 2 + ($z - $pz) ** 2 <= $this->portM ** 2) {
                        return false;
                    }
                }
            }
        }
        $coast = $this->data->coastGuard();

        return $coast->clearance($x, $z, $this->shoreM + 1) > $this->shoreM && null === $coast->check($x, $z);
    }

    /** One cell spans the exclusion radius, so only nine cells can intersect it.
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
