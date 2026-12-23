<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainRoster;
use App\Duel\Orders as DuelOrders;
use App\Economy\CommandAborted;
use App\Economy\InvalidInput;
use App\Entity\User;
use App\Faction\SignalRules;
use App\Faction\SignalService;
use App\Faction\TollService;
use App\Guest\GuestSession;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\JsonBody;
use App\Http\RateLimits;
use App\Kraken\Orders;
use App\Market\MarketRefusal;
use App\Movement\Actor;
use App\Movement\EpochRequest;
use App\Movement\IntentRequest;
use App\Movement\JoinRequest;
use App\Movement\MovementException;
use App\Movement\MovementService;
use App\Movement\SyncParts;
use App\Movement\SyncRequest;
use App\Movement\VoyageRequest;
use Doctrine\DBAL\Exception\RetryableException;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/**
 * Server-approved movement plans for captains and guests. See docs/movement-sync.md#api.
 * The actor always comes from the session: the signed-in account, or the guest identity that
 * POST /api/v1/auth/guest put there (security.yaml admits only those, via SHARED_SEA).
 */
final class MovementController
{
    public function __construct(
        private readonly MovementService $movement,
        private readonly RateLimits $limits,
        private readonly GuestSession $guests,
        private readonly CaptainRoster $roster,
        private readonly CaptainPin $pin,
    ) {
    }

    #[Route('/api/v1/movement/join', name: 'api_movement_join', methods: ['POST'])]
    public function join(#[CurrentUser] ?User $user, Request $request, #[MapRequestPayload] JoinRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $this->movement->join($actor, $body->sceneId, $body->hullId, $body->joinId, $body->resumeEpoch), join: true);
    }

    #[Route('/api/v1/movement/intent', name: 'api_movement_intent', methods: ['POST'])]
    public function intent(#[CurrentUser] ?User $user, Request $request, #[MapRequestPayload] IntentRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $this->movement->intent($actor, $body->epoch, $body->intent()), intent: true);
    }

    #[Route('/api/v1/movement/anchor/{order}', name: 'api_movement_anchor', requirements: ['order' => 'down|up'], methods: ['POST'])]
    public function anchor(#[CurrentUser] ?User $user, Request $request, string $order, #[MapRequestPayload] EpochRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $this->movement->anchor($actor, $body->epoch, 'down' === $order), intent: true);
    }

    #[Route('/api/v1/movement/dock/{port}', name: 'api_movement_dock', requirements: ['port' => '[a-z][a-z0-9-]{1,31}'], methods: ['POST'])]
    public function dock(#[CurrentUser] ?User $user, Request $request, string $port, #[MapRequestPayload] EpochRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $this->movement->dock($actor, $body->epoch, $port), intent: true);
    }

    #[Route('/api/v1/movement/hail/{target}', name: 'api_movement_hail', requirements: ['target' => '-?[1-9][0-9]{0,9}'], methods: ['POST'])]
    public function hail(#[CurrentUser] ?User $user, Request $request, int $target, #[MapRequestPayload] EpochRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $this->movement->hail($actor, $body->epoch, $target), intent: true);
    }

    #[Route('/api/v1/movement/sync', name: 'api_movement_sync', methods: ['POST'])]
    public function sync(#[CurrentUser] ?User $user, Request $request, SignalService $signals, SignalRules $factions, TollService $tolls, Orders $orders): JsonResponse
    {
        $body = SyncRequest::read($request);

        return $this->act($user, $request, function (Actor $actor) use ($body, $signals, $factions, $tolls, $orders): array|string {
            $reply = $this->movement->sync($actor, $body->epoch, $body->town, $contacts, $settlement);
            $duelling = in_array($reply['duel']['phase'] ?? '', ['countdown', 'fighting'], true);
            if (null !== $actor->userId && !isset($reply['kraken']['pollMs']) && !$duelling) {
                if (null !== $settlement) {
                    $orders->settle($settlement);
                }
                $reply['standing'] = $signals->standing($actor->userId);
                if (null !== $actor->captainId && $factions->hostile('Pirates', $reply['standing']['reputation'])) {
                    $reply['toll'] = $tolls->poll($actor->userId, $actor->captainId, $body->epoch, $contacts, $reply['serverTimeMs']);
                }
            }

            return null === $body->have ? $reply : SyncParts::encode($reply, $body->have);
        }, poll: true);
    }

    #[Route('/api/v1/movement/duel', name: 'api_movement_duel', methods: ['POST'])]
    public function duel(#[CurrentUser] ?User $user, Request $request, DuelOrders $orders): JsonResponse
    {
        return $this->act($user, $request, static function (Actor $actor) use ($orders, $request): array {
            try {
                $input = JsonBody::object($request, ['epoch', 'commandId', 'order', 'targetId', 'id', 'revision', 'side']);
            } catch (InvalidInput $e) {
                throw MovementException::invalid($e->fields);
            }

            return $orders->submit($actor, $input);
        }, intent: true);
    }

    #[Route('/api/v1/movement/kraken', name: 'api_movement_kraken', methods: ['POST'])]
    public function kraken(#[CurrentUser] ?User $user, Request $request, Orders $orders): JsonResponse
    {
        return $this->act($user, $request, static function (Actor $actor) use ($orders, $request): array {
            try {
                $input = JsonBody::object($request, ['epoch', 'id', 'revision', 'commandId', 'order']);
            } catch (InvalidInput $e) {
                throw MovementException::invalid($e->fields);
            }

            return $orders->submit($actor, $input);
        }, intent: true);
    }

    #[Route('/api/v1/movement/leave', name: 'api_movement_leave', methods: ['POST'])]
    public function leave(#[CurrentUser] ?User $user, Request $request, #[MapRequestPayload] EpochRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $this->movement->leave($actor, $body->epoch));
    }

    /**
     * Sets, replaces or cancels the captain's voyage (docs/movement-sync.md#offline-voyages).
     * Registered captains only; guests are refused with `registered_only`.
     */
    #[Route('/api/v1/movement/voyage', name: 'api_movement_voyage', methods: ['POST'])]
    public function voyage(#[CurrentUser] ?User $user, Request $request, #[MapRequestPayload] VoyageRequest $body): JsonResponse
    {
        return $this->act($user, $request, fn (Actor $actor): array => $body->cancel
            ? $this->movement->cancelVoyage($actor, $body->epoch, $body->commandId)
            : $this->movement->voyage($actor, $body->epoch, $body->commandId, $body->waypoints, $body->sails), intent: true);
    }

    /**
     * Resolves the actor, applies its rate limit (before any lock), then runs the action.
     *
     * @param callable(Actor): (array<string, mixed>|string) $action the answer, or its JSON
     */
    private function act(?User $user, Request $request, callable $action, bool $intent = false, bool $join = false, bool $poll = false): JsonResponse
    {
        try {
            $actor = $this->actor($user, $request, $join);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), Response::HTTP_CONFLICT);
        }
        if (null === $actor) {
            return ApiError::response('unauthenticated', 'Sign in first.', Response::HTTP_UNAUTHORIZED);
        }
        $intent ? $this->limits->movementIntent($actor) : $this->limits->movementSync($actor, $poll);
        try {
            $answer = $action($actor);
            if (\is_string($answer)) {
                return JsonResponse::fromJsonString($answer);
            }

            return new JsonResponse($answer, isset($answer['catchingUp']) ? Response::HTTP_ACCEPTED : Response::HTTP_OK);
        } catch (RetryableException) {
            throw CommandAborted::busy();
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode(), [], $e->extra);
        } catch (MovementException $e) {
            $response = ApiError::response($e->errorCode, $e->getMessage(), $e->status, $e->fields, $e->extra);
            if (Response::HTTP_SERVICE_UNAVAILABLE === $e->status) {
                $response->headers->set('Retry-After', '30');
            }

            return $response;
        }
    }

    /**
     * A signed-in account sails the captain its tab names (CaptainPin, docs/captains.md#tabs), else
     * its active captain; a join gives an account without one its first captain. Other calls
     * without one sail captain 0, which has no ship, so they answer not_joined.
     *
     * @throws CaptainRefusal when the tab names a captain of another account
     */
    private function actor(?User $user, Request $request, bool $join): ?Actor
    {
        if (null !== $user) {
            $userId = $user->getId() ?? throw new \LogicException('Only stored accounts sail.');
            $captainId = $this->pin->fromRequest($request, $userId)
                ?? ($join ? $this->roster->ensureActive($userId) : ($this->roster->active($userId) ?? 0));

            return Actor::captain($userId, $captainId);
        }

        return $this->guests->current($request)?->actor();
    }
}
