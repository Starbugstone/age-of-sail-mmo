<?php

declare(strict_types=1);

namespace App\Duel;

use App\Economy\CommandInput;
use App\Economy\CommandKey;
use App\Movement\MovementException;

final readonly class Order
{
    private function __construct(
        public string $command,
        public int $epoch,
        public string $order,
        public int $target = 0,
        public int $id = 0,
        public int $revision = 0,
        public string $side = '',
    ) {
    }

    /** @param array<array-key,mixed> $input */
    public static function parse(array $input): self
    {
        $command = CommandInput::commandKey($input['commandId'] ?? null);
        $epoch = $input['epoch'] ?? null;
        $order = $input['order'] ?? null;
        $target = $input['targetId'] ?? null;
        $id = $input['id'] ?? null;
        $revision = $input['revision'] ?? null;
        $side = $input['side'] ?? null;
        if ($command && is_int($epoch) && $epoch >= 1 && $epoch <= 4294967295) {
            if ('invite' === $order && 4 === count($input) && is_int($target) && $target >= 1 && $target <= 4294967295) {
                return new self($command, $epoch, $order, $target);
            }
            if (is_int($id) && $id >= 1 && $id <= 4294967295 && is_int($revision) && $revision >= 1 && $revision <= 4294967295) {
                if (5 === count($input) && in_array($order, ['accept', 'decline', 'cancel'], true)) {
                    return new self($command, $epoch, $order, id: $id, revision: $revision);
                }
                if (6 === count($input) && 'fire' === $order && in_array($side, ['port', 'starboard'], true)) {
                    return new self($command, $epoch, $order, id: $id, revision: $revision, side: $side);
                }
            }
        }
        throw MovementException::invalid(['body' => 'Supply epoch, commandId and invite with targetId, or id and revision with accept, decline, cancel or fire. Firing requires port or starboard.']);
    }

    public function hash(): string
    {
        return CommandKey::hash('duel', get_object_vars($this));
    }
}
