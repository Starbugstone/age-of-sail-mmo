<?php

declare(strict_types=1);

namespace App\Market;

use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;

final readonly class MarketActivity
{
    public function __construct(private Connection $db, private ClockInterface $clock)
    {
    }

    /** Join the caller's transaction without flushing unrelated ORM changes. */
    public function record(?int $account, string $action, ?int $ageMs = null, ?int $profit = null): void
    {
        if (null === $account) {
            return;
        }
        $this->db->insert('audit_event', [
            'actor_id' => $account,
            'occurred_at' => $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'),
            'type' => 'market.activity',
            'context' => json_encode(compact('action', 'ageMs', 'profit'), JSON_THROW_ON_ERROR),
        ]);
    }

    /** @return array<string,int|float|null> */
    public function report(int $account, int $start, int $minutes): array
    {
        $end = $start + 60 * $minutes;
        $rows = $this->db->fetchAllAssociative("SELECT occurred_at, context FROM audit_event
            WHERE type='market.activity' AND occurred_at>=? AND occurred_at<? AND actor_id=?
            ORDER BY occurred_at LIMIT 5001", [gmdate('Y-m-d H:i:s', $start), gmdate('Y-m-d H:i:s', $end), $account]);
        if (count($rows) > 5000) {
            throw new \RuntimeException('Too many events. Select a shorter interval.');
        }
        $counts = ['desk' => 0, 'survey' => 0, 'hail' => 0, 'note' => 0, 'buy' => 0, 'sell' => 0];
        $first = null;
        $profit = $losses = $old = $missing = $unknown = 0;
        foreach ($rows as $row) {
            $event = json_decode((string) $row['context'], true, 4, JSON_THROW_ON_ERROR);
            $action = $event['action'];
            ++$counts[$action];
            if (!in_array($action, ['buy', 'sell'], true)) {
                continue;
            }
            if (null === $event['ageMs']) {
                ++$missing;
            } elseif ($event['ageMs'] > 86400000) {
                ++$old;
            }
            if ('sell' === $action) {
                if (null === $event['profit']) {
                    ++$unknown;
                    continue;
                }
                $profit += $event['profit'];
                if ($event['profit'] < 0) {
                    ++$losses;
                } elseif ($event['profit'] > 0) {
                    $first ??= strtotime($row['occurred_at'].' UTC') - $start;
                }
            }
        }
        $trades = $counts['buy'] + $counts['sell'];
        $hour = 60 / $minutes;

        return $counts + [
            'firstProfitSeconds' => $first, 'profitMinorPerHour' => $profit * $hour,
            'unknownCostSales' => $unknown, 'lossShare' => $trades ? $losses / $trades : null,
            'deskPerTrade' => $trades ? $counts['desk'] / $trades : null,
            'surveyPerTrade' => $trades ? $counts['survey'] / $trades : null,
            'hailsPerHour' => $counts['hail'] * $hour, 'notesPerHour' => $counts['note'] * $hour,
            'missingObservations' => $missing, 'over24hShare' => $trades ? $old / $trades : null,
        ];
    }
}
