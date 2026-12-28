<?php

declare(strict_types=1);

namespace App\Movement;

use App\Captain\CaptainCatalog;
use App\Captain\LookInput;
use App\Economy\InvalidInput;
use App\World\SharedData;

/** Approve short walking paths from the last accepted point under the ship's lock.
 * @phpstan-type Point array{x:float,z:float}
 */
final class TownWalk
{
    /** @var array{berth:Point,runSpeed:float} */
    private array $streets;

    public function __construct(private readonly string $sharedDataDir, private readonly CaptainCatalog $catalog)
    {
        /** @var array{berth:Point,runSpeed:float} $streets */
        $streets = SharedData::json($sharedDataDir.'/captain/streets.json');
        $this->streets = $streets;
    }

    /** @return array<string,mixed> */
    public function dock(string $port, int $now): array
    {
        return ['port' => $port, 'at' => $now, ...$this->streets['berth']];
    }

    /** @param array<string,mixed>|null $old
     * @param-out bool $walking
     *
     * @return array<string,mixed>|null
     */
    public function advance(?array $old, mixed $order, int $now, ?bool &$walking = null): ?array
    {
        $walking = false;
        // A ship lying off an outpost has nowhere to walk. Making sail ends the visit.
        if (isset($old['outpost'])) {
            return $old;
        }
        // A poll without a walk takes the captain back aboard. The ship keeps her berth until she makes sail.
        if (null === $order) {
            return isset($old['look']) ? $this->dock(Json::str($old['port']), $now) : $old;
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
        $district = TownDistrict::forPort($this->sharedDataDir, Json::str($old['port']));
        // A release can move a building over a saved visitor. Resume from the berth.
        if (!$district->clear($x, $z, 0, 0)) {
            ['x' => $x, 'z' => $z] = $this->streets['berth'];
            $path = [];
        }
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
            $walking = true;
            // A lost response can leave the client's first corner behind a wall.
            // Report the accepted point and let the next poll route from there.
            if (!$district->clear($x, $z, $dx, $dz)) {
                break;
            }
            if ($budget < $length) {
                $x += $budget / $length * $dx;
                $z += $budget / $length * $dz;
                break;
            }
            // A corner on a wall must survive the round trip without drifting inside.
            $x = (float) $p['x'];
            $z = (float) $p['z'];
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
}
