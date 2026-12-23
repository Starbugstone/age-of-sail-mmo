<?php

declare(strict_types=1);

namespace App\Movement;

use App\Economy\InvalidInput;
use Symfony\Component\HttpFoundation\Request;

/**
 * Body of POST /api/v1/movement/sync, the one call a sailing tab repeats, read by hand: Symfony's
 * serializer and validator cost more than the rest of the poll's own work. `have` lists the parts
 * the tab already holds (SyncParts); a client from before it sends none and gets the whole answer.
 * With `crisis` it asks for the town in trouble, and names the state it holds ('' for none).
 * With `look` the page's lookout sees something its captain's log lacks: the server looks for itself.
 */
final readonly class SyncRequest
{
    /** A roster of 64 ships, ten merchants and the other sections, with room to spare. */
    private const MAX_PARTS = 160;

    private function __construct(public int $epoch, public mixed $town, public ?string $have, public bool $look, public ?string $crisis)
    {
    }

    /** @throws InvalidInput */
    public static function read(Request $request): self
    {
        try {
            $body = json_decode($request->getContent(), true, 8, \JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw InvalidInput::field('body', 'Send a valid JSON object.');
        }
        $epoch = \is_array($body) ? $body['epoch'] ?? null : null;
        if (!\is_int($epoch) || $epoch < 1 || $epoch > 2000000000) {
            throw InvalidInput::field('epoch', 'Send the epoch of your join.');
        }
        $have = $body['have'] ?? null;
        if (null !== $have && (!\is_string($have) || \strlen($have) > self::MAX_PARTS * SyncParts::TAG
            || 0 !== \strlen($have) % SyncParts::TAG || 1 !== preg_match('/^[A-Za-z0-9_-]*$/D', $have))) {
            throw InvalidInput::field('have', 'Send the parts of your last answer.');
        }

        $crisis = $body['crisis'] ?? null;
        if (null !== $crisis && (!\is_string($crisis) || \strlen($crisis) > 48)) {
            throw InvalidInput::field('crisis', 'Send the crisis state of your last answer.');
        }

        return new self($epoch, $body['town'] ?? null, $have, true === ($body['look'] ?? null), $crisis);
    }
}
