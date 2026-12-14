<?php

declare(strict_types=1);

namespace App\Movement;

use App\Captain\CaptainCatalog;
use App\Captain\LookInput;
use App\Economy\InvalidInput;

/** Approve short walking paths from the last accepted point under the ship's lock.
 * @phpstan-type Point array{x:float,z:float}
 */
final class TownWalk
{
    /** @var array{berth:Point,runSpeed:float,lanes:list<array{float,float}>,gates:array{float,float},merchants:list<array{x:float,z:float,r:float}>,trees:list<Point>,fountain:array{x:float,z:float,r:float}} */
    private array $streets;

    public function __construct(string $sharedDataDir, private readonly CaptainCatalog $catalog)
    {
        $this->streets = json_decode((string) file_get_contents($sharedDataDir.'/captain/streets.json'), true, 8, JSON_THROW_ON_ERROR);
    }

    /** @return array<string,mixed> */
    public function dock(string $port, int $now): array
    {
        return ['port' => $port, 'at' => $now, ...$this->streets['berth']];
    }

    /** @param array<string,mixed>|null $old
     * @return array<string,mixed>|null
     */
    public function advance(?array $old, mixed $order, int $now): ?array
    {
        // A poll sent before the dock response may arrive after it. Only a
        // visible visit is closed by a poll without a walk.
        if (null === $order) {
            return isset($old['look']) ? null : $old;
        }
        if (null === $old || !is_array($order) || ($order['port'] ?? null) !== $old['port']) {
            return null;
        }
        $path = $order['path'] ?? null;
        $heading = $order['heading'] ?? null;
        if (!is_array($path) || !array_is_list($path) || count($path) > 24 || !self::bounded($heading)) {
            throw MovementException::invalid(['town' => 'Invalid town walk.']);
        }
        try {
            $look = LookInput::parse($order['look'] ?? null, $this->catalog);
        } catch (InvalidInput) {
            throw MovementException::invalid(['town' => 'Invalid outfit.']);
        }
        $x = Json::float($old['x']);
        $z = Json::float($old['z']);
        $budget = max(0, min(10000, $now - Json::int($old['at']))) * $this->streets['runSpeed'] / 1000;
        foreach ($path as $p) {
            if (!is_array($p) || !self::bounded($p['x'] ?? null) || !self::bounded($p['z'] ?? null)) {
                throw MovementException::invalid(['town' => 'Invalid town destination.']);
            }
            $dx = (float) $p['x'] - $x;
            $dz = (float) $p['z'] - $z;
            $length = hypot($dx, $dz);
            if ($length < 1e-8) {
                continue;
            }
            // A lost response can leave the client's first corner behind a wall.
            // Report the accepted point and let the next poll route from there.
            if (!$this->clear($x, $z, $dx, $dz)) {
                break;
            }
            $fraction = min(1, $budget / $length);
            $x += $fraction * $dx;
            $z += $fraction * $dz;
            $budget -= $length;
            if ($budget <= 0) {
                break;
            }
        }
        if (isset($old['look']) && $old['look'] === $look && (float) $heading === Json::float($old['heading']) && $x === Json::float($old['x']) && $z === Json::float($old['z'])) {
            return $old;
        }

        return ['port' => $old['port'], 'at' => $now, 'x' => $x, 'z' => $z, 'heading' => (float) $heading, 'look' => $look];
    }

    private static function bounded(mixed $v): bool
    {
        return (is_float($v) || is_int($v)) && abs($v) <= 32;
    }

    /** Same swept legs as port/paths.ts, including both entrances to the building row. */
    private function clear(float $x, float $z, float $dx, float $dz): bool
    {
        if (abs($x + $dx) > 31 || $z + $dz < -4 || $z + $dz > 25.9) {
            return false;
        }
        [$low,$high] = $this->streets['gates'];
        if (max($z, $z + $dz) > $low && min($z, $z + $dz) < $high) {
            $at = static fn (float $gate): float => $x + $dx * max(0, min(1, ($gate - $z) / $dz));
            $a = 0.0 === $dz ? $x : $at($low);
            $b = 0.0 === $dz ? $x + $dx : $at($high);
            $lane = false;
            foreach ($this->streets['lanes'] as [$left,$right]) {
                if (min($a, $b) >= $left - 1e-8 && max($a, $b) <= $right + 1e-8) {
                    $lane = true;
                }
            }
            if (!$lane) {
                return false;
            }
        }
        foreach ([...$this->streets['merchants'], ...$this->streets['trees'], $this->streets['fountain']] as $o) {
            $t = max(0, min(1, (($o['x'] - $x) * $dx + ($o['z'] - $z) * $dz) / ($dx * $dx + $dz * $dz)));
            if (hypot($x + $t * $dx - $o['x'], $z + $t * $dz - $o['z']) < ($o['r'] ?? 1.45)) {
                return false;
            }
        }

        return true;
    }
}
