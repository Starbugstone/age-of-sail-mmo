<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainState;
use App\Economy\Rules\GuideCounters as RuleGuide;
use App\Economy\Rules\Outcome;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\RuleState;

/**
 * Maps between the runner's CaptainState and the pure rules (App\Economy\Rules): the captain and
 * the berth become a RuleState, an Outcome becomes Effects, a Refusal becomes a Rejection with
 * the same code.
 */
final class RuleAdapter
{
    /** Refusals about the request itself rather than the captain's situation. */
    private const INPUT_CODES = [Refusal::UNKNOWN_COMMODITY, Refusal::UNKNOWN_ITEM, Refusal::INVALID_QUANTITY];

    private function __construct()
    {
    }

    public static function state(CaptainState $s, ?string $berth): RuleState
    {
        return new RuleState(
            $s->purseMinor,
            $s->hold,
            $s->entrepot,
            $s->activeHull,
            array_keys($s->items),
            new RuleGuide($s->guideOilUnits, $s->guideProfitMinor, $s->guideStoredOilUnits),
            $berth,
        );
    }

    public static function rejection(Refusal $refusal): Rejection
    {
        return new Rejection($refusal->code, $refusal->message, \in_array($refusal->code, self::INPUT_CODES, true) ? 422 : 409);
    }

    /**
     * @param array<string, scalar|null> $receipt        the receipt body (the rules' receipt, adjusted by the command)
     * @param int                        $pricePaidMinor price recorded for an item the outcome adds
     */
    public static function effects(RuleState $before, Outcome $outcome, array $receipt, int $pricePaidMinor = 0): Effects
    {
        $after = $outcome->state;
        $cargo = [];
        foreach (['hold' => [$before->hold, $after->hold], 'entrepot' => [$before->entrepot, $after->entrepot]] as $store => [$was, $now]) {
            foreach (array_keys($was + $now) as $commodity) {
                $delta = ($now[$commodity] ?? 0) - ($was[$commodity] ?? 0);
                if (0 !== $delta) {
                    $cargo[$store][(string) $commodity] = $delta;
                }
            }
        }
        $guide = $after->guide == $before->guide ? null : new GuideCounters($after->guide->oilUnits, $after->guide->storedOilUnits, $after->guide->profitMinor);

        return new Effects(
            purseDeltaMinor: $after->purseMinor - $before->purseMinor,
            cargoDeltas: $cargo,
            itemsAdded: array_values(array_map(
                static fn (string $id): ItemGrant => new ItemGrant($id, $pricePaidMinor),
                array_diff($after->ownedItems, $before->ownedItems),
            )),
            activeHull: $after->activeHull === $before->activeHull ? null : $after->activeHull,
            guide: $guide,
            receipt: $receipt,
            ledger: array_map(
                static fn (Rules\LedgerLine $l): LedgerLine => new LedgerLine($l->account, $l->asset, $l->delta, $l->counterparty),
                $outcome->ledger,
            ),
        );
    }
}
