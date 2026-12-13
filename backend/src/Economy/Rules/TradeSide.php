<?php

declare(strict_types=1);

namespace App\Economy\Rules;

enum TradeSide: string
{
    case Buy = 'buy';
    case Sell = 'sell';
}
