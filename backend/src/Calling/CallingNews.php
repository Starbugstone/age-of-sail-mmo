<?php

declare(strict_types=1);

namespace App\Calling;

use Symfony\Contracts\Service\ResetInterface;

/** What this request changed in its own captain's calling or commission, for the answer (App\Log\LogAnswer). */
final class CallingNews implements ResetInterface
{
    /** @var array{record?:CallingRecord,task?:TaskState} */
    private array $changed = [];

    public function tell(CallingRecord|TaskState $changed): void
    {
        if ($changed instanceof CallingRecord) {
            $this->changed['record'] = $changed;
        } else {
            $this->changed['task'] = $changed;
        }
    }

    /** @return array{record?:CallingRecord,task?:TaskState} */
    public function news(): array
    {
        return $this->changed;
    }

    public function reset(): void
    {
        $this->changed = [];
    }
}
