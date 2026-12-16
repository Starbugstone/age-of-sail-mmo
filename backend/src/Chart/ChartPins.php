<?php

declare(strict_types=1);

namespace App\Chart;

use App\Economy\InvalidInput;
use App\Market\MarketRules;
use App\World\WorldMap;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;

/**
 * A captain's own pins on the world chart (docs/chart-pins.md): private notes, never game state.
 * The limit, the note length and the glyphs come from shared/data/world/chart-pins.json, the file
 * the game reads too.
 *
 * Writes lock the captain row first (backend/README.md#lock-order) and nothing else, so two tabs
 * pinning at once cannot pass the limit or pin one good twice at one town. They keep the captain
 * revision: a pin is a note, not economy state.
 *
 * @phpstan-type Pin array{id: string, x: int, z: int, icon: string, good: string|null, port: string|null, note: string}
 */
final class ChartPins
{
    public const KEY_PATTERN = '[a-f0-9]{32}';
    private const DATETIME = 'Y-m-d H:i:s';
    private const FIELDS = ['x', 'z', 'icon', 'good', 'port', 'note'];

    private readonly int $limit;
    private readonly int $noteLength;
    /** @var list<string> */
    private readonly array $glyphs;

    public function __construct(
        private readonly Connection $db,
        private readonly MarketRules $rules,
        private readonly WorldMap $world,
        private readonly ClockInterface $clock,
        string $sharedDataDir,
    ) {
        $config = json_decode((string) file_get_contents($sharedDataDir.'/world/chart-pins.json'), true, 8, \JSON_THROW_ON_ERROR);
        if (!\is_array($config) || !\is_int($config['limit'] ?? null) || !\is_int($config['noteLength'] ?? null) || !\is_array($config['glyphs'] ?? null)) {
            throw new \RuntimeException('shared/data/world/chart-pins.json is not a chart pin definition.');
        }
        $this->limit = $config['limit'];
        $this->noteLength = $config['noteLength'];
        $this->glyphs = array_values(array_filter(array_column($config['glyphs'], 'id'), is_string(...)));
    }

    public function limit(): int
    {
        return $this->limit;
    }

    /**
     * The captain's pins, oldest first. One indexed read, at most the limit.
     *
     * @return list<Pin>
     */
    public function list(int $captainId): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT pin_key, x, z, glyph, commodity_id, settlement_id, note FROM captain_chart_pin WHERE captain_id = ? ORDER BY id LIMIT '.$this->limit,
            [$captainId],
        );

        return array_map(static fn (array $row): array => [
            'id' => (string) $row['pin_key'],
            'x' => (int) $row['x'],
            'z' => (int) $row['z'],
            'icon' => (string) $row['glyph'],
            'good' => null === $row['commodity_id'] ? null : (string) $row['commodity_id'],
            'port' => null === $row['settlement_id'] ? null : (string) $row['settlement_id'],
            'note' => (string) $row['note'],
        ], $rows);
    }

    /**
     * Sets the pin $key to $input: a new pin, or a change to one the captain has. Sending the same
     * request again changes nothing. A town carries one pin per good, so pinning a good a second
     * time at the same town (another tab, a lost answer) changes that pin instead of adding one.
     *
     * @param array<string, mixed> $input the request body
     *
     * @throws InvalidInput
     * @throws ChartPinRefusal pin_limit, or no_captain when the captain was removed meanwhile
     */
    public function put(int $captainId, string $key, array $input): void
    {
        $pin = $this->validate($input);
        $now = $this->clock->now()->format(self::DATETIME);
        $this->db->transactional(function () use ($captainId, $key, $pin, $now): void {
            if (false === $this->db->fetchOne('SELECT id FROM captain WHERE id = ? FOR UPDATE', [$captainId])) {
                throw new ChartPinRefusal('no_captain', 'This captain no longer exists.');
            }
            $id = $this->db->fetchOne('SELECT id FROM captain_chart_pin WHERE captain_id = ? AND pin_key = ?', [$captainId, $key]);
            if (false === $id && null !== $pin['settlement_id'] && null !== $pin['commodity_id']) {
                $id = $this->db->fetchOne(
                    'SELECT id FROM captain_chart_pin WHERE captain_id = ? AND settlement_id = ? AND commodity_id = ? ORDER BY id LIMIT 1',
                    [$captainId, $pin['settlement_id'], $pin['commodity_id']],
                );
            }
            if (false === $id) {
                if ((int) $this->db->fetchOne('SELECT COUNT(*) FROM captain_chart_pin WHERE captain_id = ?', [$captainId]) >= $this->limit) {
                    throw new ChartPinRefusal('pin_limit', \sprintf('The chart holds %d pins. Remove one to add another.', $this->limit));
                }
                $this->db->insert('captain_chart_pin', ['captain_id' => $captainId, 'pin_key' => $key, ...$pin, 'created_at' => $now, 'updated_at' => $now]);

                return;
            }
            $this->db->update('captain_chart_pin', [...$pin, 'updated_at' => $now], ['id' => $id]);
            if (null !== $pin['settlement_id'] && null !== $pin['commodity_id']) {
                // A pin changed to a good the town already shows takes the other pin's place.
                $this->db->executeStatement(
                    'DELETE FROM captain_chart_pin WHERE captain_id = ? AND settlement_id = ? AND commodity_id = ? AND id <> ?',
                    [$captainId, $pin['settlement_id'], $pin['commodity_id'], $id],
                );
            }
        });
    }

    /** Removes the pin; removing one that is already gone is a success. */
    public function remove(int $captainId, string $key): void
    {
        $this->db->delete('captain_chart_pin', ['captain_id' => $captainId, 'pin_key' => $key]);
    }

    /**
     * @param array<string, mixed> $input
     *
     * @return array{x: int, z: int, glyph: string, commodity_id: string|null, settlement_id: string|null, note: string}
     *
     * @throws InvalidInput
     */
    private function validate(array $input): array
    {
        $errors = [];
        foreach (array_keys($input) as $field) {
            if (!\in_array($field, self::FIELDS, true)) {
                $errors[substr((string) $field, 0, 32)] = 'Unknown field.';
            }
        }
        $icon = $input['icon'] ?? null;
        if (!\is_string($icon) || !\in_array($icon, $this->glyphs, true)) {
            $errors['icon'] = 'Choose one of the chart marks.';
        }
        $good = $input['good'] ?? null;
        if (null !== $good && (!\is_string($good) || !$this->rules->known($good))) {
            $errors['good'] = 'Unknown commodity.';
        }
        $note = $input['note'] ?? '';
        if (\is_string($note) && mb_check_encoding($note, 'UTF-8')) {
            $note = trim((string) preg_replace('/[\p{C}\s]+/u', ' ', $note));
        }
        if (!\is_string($note) || !mb_check_encoding($note, 'UTF-8') || mb_strlen($note) > $this->noteLength) {
            $errors['note'] = \sprintf('Write at most %d characters.', $this->noteLength);
        }
        $port = $input['port'] ?? null;
        $town = \is_string($port) ? $this->world->settlement($port) : null;
        $x = $input['x'] ?? null;
        $z = $input['z'] ?? null;
        if (null !== $port && null === $town) {
            $errors['port'] = 'Unknown town.';
        } elseif (null !== $town) {
            // A town's pin sits on the town: the chart's position, not the client's.
            $x = (int) round($town['pos']['x']);
            $z = (int) round($town['pos']['z']);
        } else {
            $bounds = $this->world->region()['bounds'];
            if (!\is_int($x) || $x < $bounds['minX'] || $x > $bounds['maxX']) {
                $errors['x'] = 'Send a whole number of metres on the chart.';
            }
            if (!\is_int($z) || $z < $bounds['minZ'] || $z > $bounds['maxZ']) {
                $errors['z'] = 'Send a whole number of metres on the chart.';
            }
        }
        if ([] !== $errors) {
            throw new InvalidInput(\array_slice($errors, 0, 12, true));
        }
        \assert(\is_int($x) && \is_int($z) && \is_string($icon) && \is_string($note) && (null === $good || \is_string($good)));

        return ['x' => $x, 'z' => $z, 'glyph' => $icon, 'commodity_id' => $good, 'settlement_id' => null === $town ? null : $town['id'], 'note' => $note];
    }
}
