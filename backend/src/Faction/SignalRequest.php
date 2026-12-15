<?php

declare(strict_types=1);

namespace App\Faction;

use App\Economy\CommandInput;

/** Preserve JSON types. NPC actor ids are negative, every player id is positive. */
final class SignalRequest
{
    public function __construct(
        public mixed $commandId = null,
        public mixed $epoch = null,
        public mixed $targetId = null,
        public mixed $action = null,
        public mixed $sequence = null,
    ) {
    }

    /** @return array{commandId:string,epoch:int,targetId:int,action:string,sequence:int}|null */
    public function order(): ?array
    {
        $commandId = CommandInput::commandKey($this->commandId);
        $epoch = $this->epoch;
        $targetId = $this->targetId;
        $action = $this->action;
        $sequence = $this->sequence;
        if (null === $commandId || !is_int($epoch) || $epoch < 1 || $epoch > 4294967295
            || !is_int($targetId) || $targetId >= 0 || $targetId < -2000000000
            || !is_int($sequence) || $sequence < 0 || $sequence > 4294967295
            || !in_array($action, ['warn', 'menace', 'report', 'inform'], true)) {
            return null;
        }

        return compact('commandId', 'epoch', 'targetId', 'action', 'sequence');
    }
}
