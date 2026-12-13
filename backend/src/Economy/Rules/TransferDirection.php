<?php

declare(strict_types=1);

namespace App\Economy\Rules;

enum TransferDirection: string
{
    case Deposit = 'deposit';
    case Withdraw = 'withdraw';
}
