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
 */
final class GameSettings
{
    public const GUEST_PLAY = 'guest_play';
    private const GUEST_PLAY_DEFAULT = true;
    private const ATTEMPTS = 2;

    public function __construct(
        private readonly Connection $db,
        private readonly EntityManagerInterface $em,
        private readonly AuditLog $audit,
        private readonly ClockInterface $clock,
    ) {
    }

    /** One primary-key read. */
    public function guestPlayEnabled(): bool
    {
        $value = $this->db->fetchOne('SELECT value FROM game_setting WHERE name = ?', [self::GUEST_PLAY]);

        return false === $value ? self::GUEST_PLAY_DEFAULT : '1' === $value;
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
        for ($attempt = 1;; ++$attempt) {
            try {
                return $this->db->transactional(function () use ($on, $admin): bool {
                    $stored = $this->db->fetchOne('SELECT value FROM game_setting WHERE name = ? FOR UPDATE', [self::GUEST_PLAY]);
                    $old = false === $stored ? self::GUEST_PLAY_DEFAULT : '1' === $stored;
                    if ($old === $on) {
                        return false;
                    }
                    $this->db->executeStatement(
                        'INSERT INTO game_setting (name, value, updated_at, updated_by_id) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by_id = VALUES(updated_by_id)',
                        [self::GUEST_PLAY, $on ? '1' : '0', $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'), $admin->getId()],
                    );
                    $this->audit->record(AuditType::SETTINGS_GUEST_PLAY, $admin, null, ['old' => $old ? 'on' : 'off', 'new' => $on ? 'on' : 'off']);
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
