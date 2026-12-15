<?php

declare(strict_types=1);

namespace App\Admin;

use App\Audit\AuditType;
use App\Movement\MovementData;
use App\Presence\PresenceService;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;

/**
 * Read-only figures for the admin overview. Every query is bounded by an index range
 * (created_at, occurred_at, lease) or by a fixed number of days. "Online" is a live movement
 * lease on the shared sea (MovementWorldView::countLive), the heartbeat the game sends.
 */
final class Stats
{
    public const ACTIVITY_DAYS = 14;

    public function __construct(
        private readonly Connection $db,
        private readonly MovementWorldView $movement,
        private readonly MovementData $data,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @return array<string, int> */
    public function overview(): array
    {
        $now = $this->clock->now();
        $live = $this->live($now);
        $accounts = $this->db->fetchAssociative(
            "SELECT COUNT(*) AS total,
                    COALESCE(SUM(email_verified_at IS NOT NULL), 0) AS verified,
                    COALESCE(SUM(suspended_at IS NOT NULL), 0) AS suspended,
                    COALESCE(SUM(JSON_CONTAINS(roles, '\"ROLE_ADMIN\"')), 0) AS admins
             FROM user_account",
        ) ?: [];
        $since = fn (string $interval): string => $now->sub(new \DateInterval($interval))->format('Y-m-d H:i:s');
        $newAccounts = fn (string $interval): int => (int) $this->db->fetchOne('SELECT COUNT(*) FROM user_account WHERE created_at >= ?', [$since($interval)]);
        $events = fn (string $type, string $interval): int => (int) $this->db->fetchOne('SELECT COUNT(*) FROM audit_event WHERE type = ? AND occurred_at >= ?', [$type, $since($interval)]);
        $activeUsers = fn (string $interval): int => (int) $this->db->fetchOne(
            'SELECT COUNT(DISTINCT subject_id) FROM audit_event WHERE type = ? AND occurred_at >= ?',
            [AuditType::LOGIN_SUCCESS, $since($interval)],
        );
        $peak = (int) $this->db->fetchOne('SELECT COALESCE(MAX(online), 0) FROM online_sample WHERE sampled_at >= ?', [$since('P1D')]);

        return [
            'online' => $live['online'],
            'atSea' => $live['atSea'],
            'inPort' => $live['online'] - $live['atSea'],
            'guestsOnline' => $live['guests'],
            'peakOnline24h' => max($peak, $live['online']),
            'accounts' => (int) ($accounts['total'] ?? 0),
            'verified' => (int) ($accounts['verified'] ?? 0),
            'suspended' => (int) ($accounts['suspended'] ?? 0),
            'admins' => (int) ($accounts['admins'] ?? 0),
            'newAccounts24h' => $newAccounts('P1D'),
            'newAccounts7d' => $newAccounts('P7D'),
            'newAccounts30d' => $newAccounts('P30D'),
            'logins24h' => $events(AuditType::LOGIN_SUCCESS, 'P1D'),
            'failedLogins24h' => $events(AuditType::LOGIN_FAILURE, 'P1D') + $events(AuditType::LOGIN_THROTTLED, 'P1D'),
            'activeUsers24h' => $activeUsers('P1D'),
            'activeUsers7d' => $activeUsers('P7D'),
            'rejectedReports24h' => $events(AuditType::PRESENCE_REJECTED, 'P1D'),
        ];
    }

    /**
     * Sign-ups, players who signed in and failed sign-ins per UTC day, oldest first,
     * including days with no activity.
     *
     * @return list<array{date: string, signups: int, players: int, failed: int}>
     */
    public function dailyActivity(int $days = self::ACTIVITY_DAYS): array
    {
        $today = $this->clock->now()->setTime(0, 0);
        $start = $today->sub(new \DateInterval('P'.($days - 1).'D'));
        $from = $start->format('Y-m-d H:i:s');

        $series = [];
        for ($d = $start; $d <= $today; $d = $d->add(new \DateInterval('P1D'))) {
            $series[$d->format('Y-m-d')] = ['date' => $d->format('Y-m-d'), 'signups' => 0, 'players' => 0, 'failed' => 0];
        }
        foreach ($this->db->fetchAllAssociative('SELECT DATE(created_at) AS d, COUNT(*) AS n FROM user_account WHERE created_at >= ? GROUP BY d', [$from]) as $r) {
            if (isset($series[$r['d']])) {
                $series[$r['d']]['signups'] = (int) $r['n'];
            }
        }
        $rows = $this->db->fetchAllAssociative(
            'SELECT DATE(occurred_at) AS d, type, COUNT(*) AS n, COUNT(DISTINCT subject_id) AS players
             FROM audit_event WHERE occurred_at >= ? AND type IN (?, ?, ?) GROUP BY d, type',
            [$from, AuditType::LOGIN_SUCCESS, AuditType::LOGIN_FAILURE, AuditType::LOGIN_THROTTLED],
        );
        foreach ($rows as $r) {
            if (!isset($series[$r['d']])) {
                continue;
            }
            if (AuditType::LOGIN_SUCCESS === $r['type']) {
                $series[$r['d']]['players'] = (int) $r['players'];
            } else {
                $series[$r['d']]['failed'] += (int) $r['n'];
            }
        }

        return array_values($series);
    }

    /**
     * Online counts from the cron samples of the last 24 hours, oldest first.
     *
     * @return list<array{at: string, online: int, atSea: int}>
     */
    public function onlineSamples(): array
    {
        $since = $this->clock->now()->sub(new \DateInterval('P1D'))->format('Y-m-d H:i:s');

        return array_map(
            static fn (array $r): array => ['at' => (string) $r['sampled_at'], 'online' => (int) $r['online'], 'atSea' => (int) $r['at_sea']],
            $this->db->fetchAllAssociative('SELECT sampled_at, online, at_sea FROM online_sample WHERE sampled_at >= ? ORDER BY sampled_at LIMIT 1500', [$since]),
        );
    }

    public function recordOnlineSample(): void
    {
        $now = $this->clock->now();
        $live = $this->live($now);
        $this->db->executeStatement(
            'INSERT IGNORE INTO online_sample (sampled_at, online, at_sea) VALUES (?, ?, ?)',
            [$now->format('Y-m-d H:i:s'), $live['online'], $live['atSea']],
        );
    }

    /** @return array{online: int, atSea: int, guests: int} */
    private function live(\DateTimeImmutable $now): array
    {
        return $this->movement->countLive([$this->data->seaSceneId()], PresenceService::ms($now));
    }

    public function deleteSamplesBefore(\DateTimeImmutable $cutoff): int
    {
        return (int) $this->db->executeStatement('DELETE FROM online_sample WHERE sampled_at < ?', [$cutoff->format('Y-m-d H:i:s')]);
    }
}
