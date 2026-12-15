<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Entity\User;
use App\Faction\SignalRequest;
use App\Faction\SignalService;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\RateLimits;
use App\Market\MarketRefusal;
use App\Movement\MovementException;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

#[Route('/api/v1/movement/factions')]
final class FactionController
{
    public function __construct(
        private readonly SignalService $signals,
        private readonly CaptainStore $captains,
        private readonly CaptainPin $pin,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route(name: 'api_faction_standing', methods: ['GET'])]
    public function standing(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->act($user, $request);
    }

    #[Route(name: 'api_faction_signal', methods: ['POST'])]
    public function signal(#[CurrentUser] User $user, Request $request, #[MapRequestPayload(acceptFormat: 'json')] SignalRequest $body): JsonResponse
    {
        return $this->act($user, $request, $body);
    }

    private function act(User $user, Request $request, ?SignalRequest $body = null): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        null === $body ? $this->limits->captainRead($id) : $this->limits->captainWrite($id);
        try {
            $captain = $this->pin->fromRequest($request, $id) ?? $this->captains->activeId($id);
            if (null === $captain) {
                throw MovementException::of('not_joined');
            }
            $receipt = null;
            if (null !== $body) {
                $order = $body->order();
                if (null === $order || 5 !== count($request->toArray())) {
                    return ApiError::response('invalid_signal', 'Check the signal and the NPC ship.', 422);
                }
                $receipt = $this->signals->send($id, $captain, $order);
            }

            return new JsonResponse(['standing' => $this->signals->standing($captain), 'receipt' => $receipt], headers: ['Cache-Control' => 'private, no-store']);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        } catch (MovementException $e) {
            return ApiError::response($e->errorCode, $e->getMessage(), $e->status);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode());
        }
    }
}
