<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/** A rule refused the command and nothing changed. `code` is stable; `message` is player wording. */
final readonly class Refusal
{
    public const NOT_DOCKED = 'not_docked';
    public const UNKNOWN_COMMODITY = 'unknown_commodity';
    public const UNKNOWN_ITEM = 'unknown_item';
    public const INVALID_QUANTITY = 'invalid_quantity';
    public const INSUFFICIENT_FUNDS = 'insufficient_funds';
    public const HOLD_FULL = 'hold_full';
    public const NOT_ENOUGH_CARGO = 'not_enough_cargo';
    public const ENTREPOT_FULL = 'entrepot_full';
    public const ALREADY_EQUIPPED = 'already_equipped';
    public const CARGO_TOO_HEAVY = 'cargo_too_heavy';
    public const PURSE_FULL = 'purse_full';
    public const NO_PRICE = 'no_price';

    public function __construct(
        public string $code,
        public string $message,
    ) {
    }
}
