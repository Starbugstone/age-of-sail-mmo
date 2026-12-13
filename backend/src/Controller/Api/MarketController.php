<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Economy\CommandInput;
use App\Entity\User;
use App\Http\ApiError;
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
        #[Target('coastal_market.limiter')] private readonly RateLimiterFactoryInterface $limiter,
    ) {
    }

    #[Route(name: 'api_market', methods: ['GET'])]
    public function view(#[CurrentUser] User $user, string $port): JsonResponse
    {
        return $this->market($user, $port);
    }

    #[Route(name: 'api_market_trade', methods: ['POST'])]
    public function trade(#[CurrentUser] User $user, string $port, Request $request, #[MapRequestPayload] OrderRequest $body): JsonResponse
    {
        if (6 !== count($request->toArray())) {
            return ApiError::response('invalid_order', 'Check the market order.', 422);
        }

        return $this->market($user, $port, $body);
    }

    private function market(User $user, string $port, ?OrderRequest $order = null): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        if (!$this->limiter->create('user:'.$id)->consume()->isAccepted()) {
            return ApiError::response('busy', 'Please wait before refreshing.', 429);
        }
        try {
            $receipt = null;
            if (null !== $order) {
                $key = CommandInput::commandKey($order->commandId);
                $params = $order->order();
                if (null === $key || null === $params) {
                    return ApiError::response('invalid_order', 'Check the market order.', 422);
                }
                $receipt = $this->service->trade($id, $port, $key, $params);
            }

            return new JsonResponse(['board' => $this->service->board($id, $port), 'receipt' => $receipt], headers: ['Cache-Control' => 'private, no-store']);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode());
        }
    }
}
