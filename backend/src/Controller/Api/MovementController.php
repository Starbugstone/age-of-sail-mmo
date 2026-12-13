<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\User;
use App\Http\ApiError;
use App\Http\RateLimits;
use App\Movement\EpochRequest;
use App\Movement\IntentRequest;
use App\Movement\JoinRequest;
use App\Movement\MovementException;
use App\Movement\MovementService;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/** Server-approved movement plans. See docs/movement-sync.md#api. */
final class MovementController
{
    public function __construct(
        private readonly MovementService $movement,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('/api/v1/movement/join', name: 'api_movement_join', methods: ['POST'])]
    public function join(#[CurrentUser] User $user, #[MapRequestPayload] JoinRequest $body): JsonResponse
    {
        $this->limits->movementSync(self::id($user));

        return self::answer(fn (): array => $this->movement->join(self::id($user), $body->sceneId, $body->hullId, $body->joinId, $body->resumeEpoch));
    }

    #[Route('/api/v1/movement/intent', name: 'api_movement_intent', methods: ['POST'])]
    public function intent(#[CurrentUser] User $user, #[MapRequestPayload] IntentRequest $body): JsonResponse
    {
        $this->limits->movementIntent(self::id($user));

        return self::answer(fn (): array => $this->movement->intent(self::id($user), $body->epoch, $body->intent()));
    }

    #[Route('/api/v1/movement/sync', name: 'api_movement_sync', methods: ['POST'])]
    public function sync(#[CurrentUser] User $user, #[MapRequestPayload] EpochRequest $body): JsonResponse
    {
        $this->limits->movementSync(self::id($user));

        return self::answer(fn (): array => $this->movement->sync(self::id($user), $body->epoch));
    }

    #[Route('/api/v1/movement/leave', name: 'api_movement_leave', methods: ['POST'])]
    public function leave(#[CurrentUser] User $user, #[MapRequestPayload] EpochRequest $body): JsonResponse
    {
        $this->limits->movementSync(self::id($user));

        return self::answer(fn (): array => $this->movement->leave(self::id($user), $body->epoch));
    }

    /** @param callable(): array<string, mixed> $action */
    private static function answer(callable $action): JsonResponse
    {
        try {
            return new JsonResponse($action());
        } catch (MovementException $e) {
            return ApiError::response($e->errorCode, $e->getMessage(), $e->status);
        }
    }

    private static function id(User $user): int
    {
        return $user->getId() ?? throw new \LogicException('Only stored accounts sail.');
    }
}
