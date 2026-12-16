<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Chart\ChartPinRefusal;
use App\Chart\ChartPins;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\RateLimits;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The tab captain's chart pins (docs/api.md#chart-pins). The session decides the account and the
 * X-Maestrale-Captain header chooses among its captains (docs/captains.md#tabs); no body or path
 * field names a captain. Every answer carries the whole list, so a tab is in step after any call.
 */
#[Route('/api/v1/captain/pins')]
#[IsGranted('ROLE_USER')]
final class ChartPinsController
{
    public function __construct(
        private readonly ChartPins $pins,
        private readonly CaptainStore $captains,
        private readonly CaptainPin $pin,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('', name: 'api_chart_pins', methods: ['GET'])]
    public function list(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->captainRead($userId);
        $captainId = $this->captain($request, $userId);

        return $captainId instanceof JsonResponse ? $captainId : $this->answer($captainId);
    }

    /** `{"x": 1200, "z": -5300, "icon": "warning", "good": null, "port": null, "note": "Shoals"}`. */
    #[Route('/{key}', name: 'api_chart_pin_put', requirements: ['key' => ChartPins::KEY_PATTERN], methods: ['PUT'])]
    public function put(#[CurrentUser] User $user, Request $request, string $key): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->chartPins($userId);
        try {
            $body = json_decode($request->getContent(), true, 4, \JSON_THROW_ON_ERROR | \JSON_BIGINT_AS_STRING);
        } catch (\JsonException) {
            $body = null;
        }
        if (!\is_array($body) || array_is_list($body)) {
            return ApiError::response('invalid_input', 'Check the highlighted fields.', 422, ['body' => 'Send a JSON object.']);
        }
        $captainId = $this->captain($request, $userId);
        if ($captainId instanceof JsonResponse) {
            return $captainId;
        }
        try {
            /** @var array<string, mixed> $body */
            $this->pins->put($captainId, $key, $body);
        } catch (ChartPinRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        }

        return $this->answer($captainId);
    }

    #[Route('/{key}', name: 'api_chart_pin_delete', requirements: ['key' => ChartPins::KEY_PATTERN], methods: ['DELETE'])]
    public function delete(#[CurrentUser] User $user, Request $request, string $key): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->chartPins($userId);
        $captainId = $this->captain($request, $userId);
        if ($captainId instanceof JsonResponse) {
            return $captainId;
        }
        $this->pins->remove($captainId, $key);

        return $this->answer($captainId);
    }

    private function answer(int $captainId): JsonResponse
    {
        return new JsonResponse(['pins' => $this->pins->list($captainId), 'limit' => $this->pins->limit()], headers: ['Cache-Control' => 'private, no-store']);
    }

    private function captain(Request $request, int $userId): int|JsonResponse
    {
        try {
            $id = $this->pin->fromRequest($request, $userId) ?? $this->captains->activeId($userId);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        }

        return $id ?? ApiError::response('no_captain', 'Commission a captain first.', 409);
    }

    private static function id(User $user): int
    {
        return $user->getId() ?? throw new \LogicException('Only stored accounts keep chart pins.');
    }
}
