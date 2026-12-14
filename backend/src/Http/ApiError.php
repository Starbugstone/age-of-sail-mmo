<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/** Error body of every API response: {"error": {"code": "...", "message": "...", "fields"?: {...}}}. */
final class ApiError
{
    private function __construct()
    {
    }

    public static function isApi(Request $request): bool
    {
        return str_starts_with($request->getPathInfo(), '/api/');
    }

    /**
     * @param array<string, string>     $fields
     * @param array<string, int|string> $extra  further members of the error object, e.g. a refused leg index
     */
    public static function response(string $code, string $message, int $status, array $fields = [], array $extra = []): JsonResponse
    {
        $error = ['code' => $code, 'message' => $message, ...$extra];
        if ([] !== $fields) {
            $error['fields'] = $fields;
        }

        return new JsonResponse(['error' => $error], $status);
    }
}
