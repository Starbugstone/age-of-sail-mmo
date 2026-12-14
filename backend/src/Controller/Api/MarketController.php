<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Economy\CommandInput;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\Market\OrderRequest;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

#[Route('/api/v1/markets/{port}', requirements: ['port' => 'gn-[0-9]{1,10}'])]
final class MarketController
{
    public function __construct(
        private readonly MarketService $service,
        private readonly CaptainPin $pin,
        #[Target('coastal_market.limiter')] private readonly RateLimiterFactoryInterface $limiter,
    ) {
    }

    #[Route(name: 'api_market', methods: ['GET'])]
    public function view(#[CurrentUser] User $user, string $port, Request $request): JsonResponse
    {
        return $this->market($user, $port, $request);
    }

    #[Route(name: 'api_market_trade', methods: ['POST'])]
    public function trade(#[CurrentUser] User $user, string $port, Request $request, #[MapRequestPayload] OrderRequest $body): JsonResponse
    {
        if (6 !== count($request->toArray())) {
            return ApiError::response('invalid_order', 'Check the market order.', 422);
        }

        return $this->market($user, $port, $request, $body);
    }

    /** The tab's captain (CaptainPin, docs/captains.md#tabs), else the account's active captain. */
    private function market(User $user, string $port, Request $request, ?OrderRequest $order = null): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        if (!$this->limiter->create('user:'.$id)->consume()->isAccepted()) {
            return ApiError::response('busy', 'Please wait before refreshing.', 429);
        }
        try {
            $captainId = $this->pin->fromRequest($request, $id);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        }
        try {
            $receipt = null;
            if (null !== $order) {
                $key = CommandInput::commandKey($order->commandId);
                $params = $order->order();
                if (null === $key || null === $params) {
                    return ApiError::response('invalid_order', 'Check the market order.', 422);
                }
                $receipt = $this->service->trade($id, $captainId, $port, $key, $params);
            }

            return new JsonResponse(['board' => $this->service->board($id, $captainId, $port), 'receipt' => $receipt], headers: ['Cache-Control' => 'private, no-store']);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode());
        }
    }
}
