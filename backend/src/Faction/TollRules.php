<?php

declare(strict_types=1);

namespace App\Faction;

use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Market\MarketRules;
use App\Movement\ChallengeWaters;
use App\Movement\Json;
use App\Movement\Shipping;

/**
 * @phpstan-import-type Contact from Shipping
 * @phpstan-import-type Vessel from \App\Movement\MerchantFleet
 *
 * @phpstan-type Patrol array{ship:Vessel,challenging:bool}
 */
final class TollRules
{
    /** @var array{challengeRangeM:int,tollPercent:int,tollMinMinor:int,tollMaxMinor:int,safePassageMs:int,tollChancePerChallenge:float,tollDeadlineMs:int,sameShipMs:int} */
    public readonly array $terms;

    public function __construct(string $sharedDataDir, private readonly MarketRules $market, private readonly Shipping $shipping, private readonly ChallengeWaters $waters)
    {
        /** @var array{challengeRangeM:int,tollPercent:int,tollMinMinor:int,tollMaxMinor:int,safePassageMs:int,tollChancePerChallenge:float,tollDeadlineMs:int,sameShipMs:int} $terms */
        $terms = Json::decode((string) file_get_contents($sharedDataDir.'/economy/factions.json'));
        if ($terms['tollPercent'] < 1 || $terms['tollPercent'] > 100 || $terms['tollMinMinor'] < 1
            || $terms['tollMaxMinor'] < $terms['tollMinMinor'] || $terms['safePassageMs'] < 1
            || $terms['tollDeadlineMs'] < 1 || $terms['tollDeadlineMs'] > $terms['sameShipMs']
            || $terms['tollChancePerChallenge'] < 0 || $terms['tollChancePerChallenge'] > 1) {
            throw new \LogicException('Invalid patrol toll settings.');
        }
        $this->terms = $terms;
    }

    /** Match challengeTarget: an opposing merchant closer to the patrol draws its challenge.
     * @param list<Contact> $contacts
     *
     * @return list<Patrol>
     */
    public function patrols(array $contacts, int $ms): array
    {
        $result = [];
        foreach ($contacts as $c) {
            if ($c['range'] > $this->terms['challengeRangeM'] || !$c['ship']['armed'] || 'Pirates' !== $c['ship']['faction']) {
                continue;
            }
            $challenging = $this->waters->allows($c['observer']);
            $p = $this->shipping->position($c['lane'], $c['ship'], $ms);
            foreach ($contacts as $other) {
                if ('Merchants' === $other['ship']['faction']) {
                    $q = $this->shipping->position($other['lane'], $other['ship'], $ms);
                    if (hypot($p['x'] - $q['x'], $p['z'] - $q['z']) < $c['range']) {
                        $challenging = false;
                        break;
                    }
                }
            }
            $result[] = ['ship' => $c['ship'], 'challenging' => $challenging];
        }

        return $result;
    }

    public function quote(int $purse): int
    {
        $min = $this->terms['tollMinMinor'];

        return $purse < $min ? 0 : min($this->terms['tollMaxMinor'], max($min, intdiv($purse * $this->terms['tollPercent'], 100)));
    }

    /** @param array<string,int> $hold */
    public function seizure(array $hold, string $name): Effects
    {
        $goods = array_keys($hold);
        $rank = fn (string $id) => [$this->market->unitMassKg($id), -$this->market->baseMinor($id), $id];
        usort($goods, static fn (string $a, string $b) => $rank($a) <=> $rank($b));
        $value = 0;
        $changes = $ledger = [];
        foreach ($goods as $id) {
            $price = $this->market->baseMinor($id);
            $units = $price > 0 ? min($hold[$id], intdiv($this->terms['tollMinMinor'] - $value, $price)) : 0;
            if ($units > 0) {
                $value += $units * $price;
                $changes[$id] = -$units;
                $ledger[] = new LedgerLine('hold', $id, -$units, 'sink:toll');
            }
        }

        return new Effects(cargoDeltas: ['hold' => $changes], receipt: ['patrol' => $name, 'action' => 'cargo', 'amountMinor' => $value], ledger: $ledger);
    }
}
