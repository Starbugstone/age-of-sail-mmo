<?php

declare(strict_types=1);

namespace App\Log;

/**
 * Reads deeds out of the receipts the economy already wrote for a captain. A receipt is only
 * written by a command that passed every check, so it is evidence and not a claim.
 *
 * @phpstan-import-type Deed from LogRules
 */
final class Receipts
{
    /**
     * @param array<string,mixed> $receipt
     *
     * @return array{?string, list<Deed>} the port it happened at and the deeds
     */
    public static function deeds(string $command, array $receipt): array
    {
        $port = self::text($receipt, 'settlementId');
        $deeds = [];
        switch ($command) {
            case 'market':
                $deeds[] = ['type' => 'port', 'id' => $port];
                if ('sell' === self::text($receipt, 'side')) {
                    $deeds[] = ['type' => 'sale', 'good' => self::text($receipt, 'commodity'), 'profit' => self::profit($receipt), 'units' => self::number($receipt, 'units')];
                }
                break;
            case 'transfer':
            case 'repair':
            case 'refit':
                $deeds[] = ['type' => 'port', 'id' => $port];
                break;
            case 'fishing':
                if ('haul' === self::text($receipt, 'side')) {
                    $deeds[] = ['type' => 'catch', 'units' => self::number($receipt, 'units'), 'ground' => self::text($receipt, 'groundKind')];
                }
                break;
            case 'outpost':
                $deeds[] = ['type' => 'outpost', 'id' => self::text($receipt, 'outpostId'), 'good' => self::text($receipt, 'commodity'), 'profit' => self::profit($receipt)];
                break;
            case 'signal':
                $deeds[] = ['type' => 'signal', 'action' => self::text($receipt, 'action'), 'reputation' => self::number($receipt, 'reputation'), 'silver' => self::number($receipt, 'silverMinor')];
                break;
            case 'calling':
                if ('finish' === self::text($receipt, 'action')) {
                    $deeds[] = ['type' => 'patron', 'id' => self::text($receipt, 'patron')];
                }
                break;
            case 'kraken_prize':
                $deeds[] = ['type' => 'kraken'];
                break;
        }

        return ['' === $port ? null : $port, array_values(array_filter($deeds, static fn (array $deed): bool => !\in_array('', $deed, true)))];
    }

    /** @param array<string,mixed> $receipt */
    private static function profit(array $receipt): ?int
    {
        return \is_int($receipt['profit'] ?? null) ? $receipt['profit'] : null;
    }

    /** @param array<string,mixed> $receipt */
    private static function text(array $receipt, string $field): string
    {
        return \is_string($receipt[$field] ?? null) ? $receipt[$field] : '';
    }

    /** @param array<string,mixed> $receipt */
    private static function number(array $receipt, string $field): int
    {
        return \is_int($receipt[$field] ?? null) ? $receipt[$field] : 0;
    }
}
