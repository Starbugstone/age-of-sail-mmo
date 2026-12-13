<?php

declare(strict_types=1);

namespace App\Http;

use App\Economy\InvalidInput;
use Symfony\Component\HttpFoundation\Request;

/**
 * Decodes a JSON object body for endpoints that validate field by field (captain and economy
 * commands). Unknown fields are refused, so a forged purse, price or captain id is an error
 * rather than silently ignored. ApiRequestGuard already capped the size and checked the type.
 */
final class JsonBody
{
    private function __construct()
    {
    }

    /**
     * @param list<string> $allowed
     *
     * @return array<string, mixed>
     *
     * @throws InvalidInput
     */
    public static function object(Request $request, array $allowed): array
    {
        try {
            $data = json_decode($request->getContent(), true, 16, \JSON_THROW_ON_ERROR | \JSON_BIGINT_AS_STRING);
        } catch (\JsonException) {
            throw InvalidInput::field('body', 'Send a valid JSON object.');
        }
        if (!\is_array($data) || (array_is_list($data) && [] !== $data)) {
            throw InvalidInput::field('body', 'Send a JSON object.');
        }
        $unknown = [];
        foreach (array_keys($data) as $key) {
            if (!\in_array($key, $allowed, true)) {
                $unknown[substr((string) $key, 0, 32)] = 'Unknown field.';
            }
        }
        if ([] !== $unknown) {
            throw new InvalidInput(\array_slice($unknown, 0, 12, true));
        }

        /** @var array<string, mixed> */
        return $data;
    }
}
