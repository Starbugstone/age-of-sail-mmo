<?php

declare(strict_types=1);

namespace App\Settings;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\RetryableException;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;

/**
 * Settings that administrators change at run time, stored in game_setting. A missing row
 * reads as the default.
 *
 * Guest play: anonymous visitors may play the online game with demo rules and no saves. The
 * game reads the switch from GET /api/v1/auth/session. It is on by default.
 *
 * Captain limit: how many captains an account may commission unless an administrator gave the
 * account its own limit (user_account.captain_limit). Default 6 while we test.
 */
final class GameSettings
{
    public const GUEST_PLAY = 'guest_play';
    private const GUEST_PLAY_DEFAULT = true;

    /** How many captains an account may have unless it has its own limit (docs/captains.md#limits). */
    public const CAPTAIN_LIMIT = 'captain_limit';
    public const CAPTAIN_LIMIT_DEFAULT = 6;
    public const CAPTAIN_LIMIT_MAX = 20;
    private const ATTEMPTS = 2;

    public function __construct(
        private readonly Connection $db,
        private readonly string $sharedDataDir,
        private readonly EntityManagerInterface $em,
        private readonly AuditLog $audit,
        private readonly ClockInterface $clock,
    ) {
    }

    private function fogDefault(): bool
    {
        return (bool) json_decode((string) file_get_contents($this->sharedDataDir.'/economy/market-book.json'), true, 16, \JSON_THROW_ON_ERROR)['marketFog'];
    }

    public function marketFog(): bool
    {
        $value = $this->db->fetchOne("SELECT value FROM game_setting WHERE name='market_fog'");

        return false === $value ? $this->fogDefault() : '1' === $value;
    }

    public function setMarketFog(bool $on, User $admin): bool
    {
        return $this->write('market_fog', $on ? '1' : '0', $admin, function (string|false $stored) use ($on): ?array {
            $old = false === $stored ? $this->fogDefault() : '1' === $stored;

            return $old === $on ? null : [AuditType::SETTINGS_MARKET_FOG, ['old' => $old, 'new' => $on]];
        });
    }

    /** One primary-key read. */
    public function guestPlayEnabled(): bool
    {
        $value = $this->db->fetchOne('SELECT value FROM game_setting WHERE name = ?', [self::GUEST_PLAY]);

        return false === $value ? self::GUEST_PLAY_DEFAULT : '1' === $value;
    }

    /** One primary-key read; an unreadable stored value reads as the default. */
    public function captainLimit(): int
    {
        $value = $this->db->fetchOne('SELECT value FROM game_setting WHERE name = ?', [self::CAPTAIN_LIMIT]);

        return false === $value || !ctype_digit((string) $value) ? self::CAPTAIN_LIMIT_DEFAULT : max(1, min(self::CAPTAIN_LIMIT_MAX, (int) $value));
    }

    /** The global limit with who changed it last, for the settings page. */
    public function captainLimitSetting(): CaptainLimit
    {
        $row = $this->db->fetchAssociative(
            'SELECT s.updated_at, s.updated_by_id, u.display_name FROM game_setting s LEFT JOIN user_account u ON u.id = s.updated_by_id WHERE s.name = ?',
            [self::CAPTAIN_LIMIT],
        );
        if (false === $row) {
            return new CaptainLimit($this->captainLimit());
        }

        return new CaptainLimit(
            $this->captainLimit(),
            new \DateTimeImmutable((string) $row['updated_at'], new \DateTimeZone('UTC')),
            null === $row['updated_by_id'] ? null : (int) $row['updated_by_id'],
            null === $row['display_name'] ? null : (string) $row['display_name'],
        );
    }

    /**
     * Writes the global captain limit and a settings.captain_limit audit row in one transaction,
     * like setGuestPlay(). Existing captains above a lowered limit are kept; the account just
     * cannot commission more. Returns false when the value is unchanged.
     */
    public function setCaptainLimit(int $limit, User $admin): bool
    {
        if ($limit < 1 || $limit > self::CAPTAIN_LIMIT_MAX) {
            throw new \InvalidArgumentException(\sprintf('The captain limit is between 1 and %d.', self::CAPTAIN_LIMIT_MAX));
        }

        return $this->write(self::CAPTAIN_LIMIT, (string) $limit, $admin, function (string|false $stored) use ($limit): ?array {
            $old = false === $stored || !ctype_digit($stored) ? self::CAPTAIN_LIMIT_DEFAULT : (int) $stored;

            return $old === $limit ? null : [AuditType::SETTINGS_CAPTAIN_LIMIT, ['old' => $old, 'new' => $limit]];
        });
    }

    public function guestPlay(): GuestPlay
    {
        $row = $this->db->fetchAssociative(
            'SELECT s.value, s.updated_at, s.updated_by_id, u.display_name FROM game_setting s LEFT JOIN user_account u ON u.id = s.updated_by_id WHERE s.name = ?',
            [self::GUEST_PLAY],
        );
        if (false === $row) {
            return new GuestPlay(self::GUEST_PLAY_DEFAULT);
        }

        return new GuestPlay(
            '1' === $row['value'],
            new \DateTimeImmutable((string) $row['updated_at'], new \DateTimeZone('UTC')),
            null === $row['updated_by_id'] ? null : (int) $row['updated_by_id'],
            null === $row['display_name'] ? null : (string) $row['display_name'],
        );
    }

    /**
     * Writes the switch and a settings.guest_play audit row in one transaction. Setting the
     * current value changes nothing and returns false.
     *
     * The row is read with a locking read, so two administrators acting at once are serialised.
     * When the row does not exist yet, both may pass the read and one insert then deadlocks;
     * InnoDB rolls that attempt back and it runs once more, now finding the row.
     */
    public function setGuestPlay(bool $on, User $admin): bool
    {
        return $this->write(self::GUEST_PLAY, $on ? '1' : '0', $admin, function (string|false $stored) use ($on): ?array {
            $old = false === $stored ? self::GUEST_PLAY_DEFAULT : '1' === $stored;

            return $old === $on ? null : [AuditType::SETTINGS_GUEST_PLAY, ['old' => $old ? 'on' : 'off', 'new' => $on ? 'on' : 'off']];
        });
    }

    /**
     * Locks the setting row, asks $change for the audit row ([type, context], or null when the
     * value is unchanged), then writes value and audit row in one transaction.
     *
     * @param callable(string|false): (array{string, array<string, mixed>}|null) $change
     */
    private function write(string $name, string $value, User $admin, callable $change): bool
    {
        for ($attempt = 1;; ++$attempt) {
            try {
                return $this->db->transactional(function () use ($name, $value, $admin, $change): bool {
                    $stored = $this->db->fetchOne('SELECT value FROM game_setting WHERE name = ? FOR UPDATE', [$name]);
                    $audit = $change(false === $stored ? false : (string) $stored);
                    if (null === $audit) {
                        return false;
                    }
                    $this->db->executeStatement(
                        'INSERT INTO game_setting (name, value, updated_at, updated_by_id) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by_id = VALUES(updated_by_id)',
                        [$name, $value, $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'), $admin->getId()],
                    );
                    $this->audit->record($audit[0], $admin, null, $audit[1]);
                    $this->em->flush();

                    return true;
                });
            } catch (RetryableException $e) {
                if ($attempt >= self::ATTEMPTS) {
                    throw $e;
                }
            }
        }
    }
}
