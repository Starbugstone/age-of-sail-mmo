<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainStore;

/**
 * Economy use cases for the API: trades, entrepôt transfers and shipyard orders through
 * CaptainCommandRunner (captain row lock first), and the captain's receipt history.
 */
final class EconomyService
{
    public const RECEIPTS_MAX = 50;

    public function __construct(
        private readonly CaptainCommandRunner $runner,
        private readonly CaptainStore $store,
    ) {
    }

    public function run(int $userId, string $commandId, TradeCommand|TransferCommand|YardOrderCommand $command): CommandOutcome
    {
        return $this->runner->run($userId, $command, CommandKey::of($commandId, $command->name(), $command->params()));
    }

    /**
     * @return array{receipts: list<array{id: int, command: string, response: array<string, mixed>, createdAt: string}>, next: int|null}
     *
     * @throws CommandAborted without a captain
     */
    public function receipts(int $userId, ?int $beforeId, int $limit): array
    {
        $limit = max(1, min($limit, self::RECEIPTS_MAX));
        $rows = $this->store->receipts($userId, $beforeId, $limit) ?? throw CommandAborted::captainMissing();

        return [
            'receipts' => array_map(static fn (array $r): array => [
                'id' => $r['id'],
                'command' => $r['command'],
                'response' => $r['response'],
                'createdAt' => $r['createdAt']->format('Y-m-d\TH:i:s\Z'),
            ], $rows),
            'next' => \count($rows) === $limit ? $rows[\count($rows) - 1]['id'] : null,
        ];
    }
}
