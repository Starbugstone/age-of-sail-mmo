<?php

declare(strict_types=1);

namespace EconomyTrial;

use App\Market\FoodStores;

/** Matched runs at one-call villages and a hub, independent of the itinerant fleet.
 * Each port has its own buyer. No sale, transfer, outside funding or teleportation. */
function buyouts(Sea $sea): array
{
    $ports = array_map(fn ($route) => $sea->routes[$route]['a'], [362, 354, 371, 229]);
    $markets = [];
    foreach ([0, 1, 10] as $factor) {
        $markets[$factor] = new Market($sea->rules);
    }
    $report = [];
    $stop = $sea->start + 86400000;
    for ($at = $sea->start; $at < min($sea->end, $stop + 7 * 86400000); $at += $sea->step) {
        foreach ($ports as $port) {
            $frame = $sea->frame($port, $at);
            $name = $sea->towns[$port]['name'];
            foreach ($markets as $factor => $market) {
                $market->open($frame);
                if (0 === $factor) {
                    $control = $market->board($port);
                    continue;
                }
                $report[$name][$factor] ??= [
                    'spent' => 0, 'kg' => 0, 'emptyBells' => 0, 'famishedBells' => 0,
                    'extraFamishedBells' => 0, 'recoveryHours' => null,
                ];
                $row = &$report[$name][$factor];
                if ($at < $stop) {
                    foreach (['grain', 'fresh-fish', 'salted-fish'] as $id) {
                        if (!isset($control[$id])) {
                            continue;
                        }
                        $cash = $factor * $sea->rules->grant() - $row['spent'];
                        $free = (int) $sea->hull->cargoCapacityKg - $row['kg'];
                        $units = $market->affordable($port, $id, $cash, $free);
                        if (!$units) {
                            continue;
                        }
                        $row['spent'] += $market->fill($port, $id, $units, true);
                        $row['kg'] += $units * $sea->rules->unitMassKg($id);
                        if ($row['kg'] > $sea->hull->cargoCapacityKg || $row['spent'] > $factor * $sea->rules->grant()) {
                            throw new \LogicException('Buyout outside budget');
                        }
                    }
                }
                $board = $market->board($port);
                $stock = $reference = 0;
                foreach (FoodStores::IDS as $id) {
                    $stock += $board[$id]['stock'] ?? 0;
                    $reference += $control[$id]['stock'] ?? 0;
                }
                if ($at < $stop) {
                    if ($at + $sea->step === $stop && $reference && 10 * $stock >= 9 * $reference) {
                        $row['recoveryHours'] = 0;
                    }
                    $hungry = 'Famished' === ($board['grain']['line']['cause'] ?? null);
                    $row['emptyBells'] += (int) (0 === $stock);
                    $row['famishedBells'] += (int) $hungry;
                    $row['extraFamishedBells'] += (int) ($hungry && 'Famished' !== ($control['grain']['line']['cause'] ?? null));
                } elseif (null === $row['recoveryHours'] && $reference && 10 * $stock >= 9 * $reference) {
                    $row['recoveryHours'] = ($at - $stop + $sea->step) / 3600000;
                }
                unset($row);
            }
        }
    }

    return $report;
}
