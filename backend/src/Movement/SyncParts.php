<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * A sync answer cut into parts, so a poll carries only what the tab does not hold yet
 * (docs/movement-sync.md#small-answers). Each part is named by a digest of its own content: the
 * answer lists the names of all its parts in order and the content of the new ones. Nothing is
 * remembered between polls. A lost, repeated or late answer cannot leave a tab with a wrong
 * ship, and the names a tab claims to hold only decide what is left out of its own answer.
 *
 * @phpstan-type Part array{string, mixed}
 */
final class SyncParts
{
    /** Characters in a name: 36 bits, compared only with a tab's own previous parts. */
    public const TAG = 6;
    private const JSON = \JSON_THROW_ON_ERROR | \JSON_UNESCAPED_SLASHES | \JSON_UNESCAPED_UNICODE;
    /** Always sent: they change on every poll. */
    private const HEAD = ['serverTimeMs' => true, 'leaseUntilMs' => true, 'nextPollMs' => true];

    private function __construct()
    {
    }

    /**
     * @param array<string, mixed> $answer the whole answer
     * @param string               $have   names of the parts the tab holds, joined
     */
    public static function encode(array $answer, string $have): string
    {
        $held = array_flip(str_split($have, self::TAG));
        $tags = '';
        $new = [];
        foreach (self::parts($answer) as $part) {
            $json = json_encode($part, self::JSON);
            $tag = substr(strtr(base64_encode(hash('xxh3', $json, true)), '+/', '-_'), 0, self::TAG);
            $tags .= $tag;
            if (!isset($held[$tag])) {
                $new[$tag] = json_encode((string) $tag, self::JSON).':'.$json;
            }
        }
        $head = substr(json_encode(array_intersect_key($answer, self::HEAD), self::JSON), 0, -1);

        return $head.($tags === $have ? '' : ',"tags":"'.$tags.'"').([] === $new ? '' : ',"parts":{'.implode(',', $new).'}').'}';
    }

    /**
     * @param array<string, mixed> $answer
     *
     * @return \Generator<int, Part>
     */
    private static function parts(array $answer): \Generator
    {
        foreach (array_diff_key($answer, self::HEAD) as $name => $value) {
            if ('roster' === $name) {
                foreach (Json::arr($value) as $ship) {
                    yield ['ship', self::ship(Json::arr($ship))];
                }
            } elseif ('sea' === $name) {
                $sea = Json::arr($value);
                foreach (Json::arr($sea['merchants'] ?? []) as $merchant) {
                    yield ['merchant', $merchant];
                }
                unset($sea['merchants']);
                yield ['sea', $sea];
            } elseif ('voyage' === $name) {
                // The marks of a course stay; its progress moves on every poll.
                $voyage = Json::arr($value);
                yield ['waypoints', $voyage['waypoints'] ?? []];
                unset($voyage['waypoints']);
                yield ['voyage', $voyage];
            } elseif ('plan' === $name) {
                // The wind has its own part.
                yield ['plan', array_diff_key(Json::arr($value), ['wind' => true])];
            } else {
                yield [$name, $value];
            }
        }
    }

    /**
     * Another ship. Its plan needs neither the caller's own scene, nor the wind it was planned
     * with, nor an end time that the legs already give.
     *
     * @param array<array-key, mixed> $ship
     *
     * @return array<array-key, mixed>
     */
    private static function ship(array $ship): array
    {
        $plan = Json::arr($ship['plan']);
        $start = Json::arr($plan['start']);
        $ship['plan'] = [
            $plan['epoch'], $plan['rev'], $plan['t0'], $plan['end'],
            [$start['x'], $start['z'], $start['h'], $start['v']],
            array_map(static function (mixed $leg): array {
                $l = Json::arr($leg);

                return [$l['ms'], $l['w'], $l['vt'], $l['tau'], $l['s']];
            }, array_values(Json::arr($plan['legs']))),
        ];

        return $ship;
    }
}
