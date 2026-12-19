<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainQuery;
use App\Captain\CaptainRefusal;
use App\Economy\CommandInput;
use App\Economy\FleetBank;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\JsonBody;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\Market\OrderRequest;
use App\Market\ProductRequest;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapQueryString;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

#[Route('/api/v1', requirements: ['port' => 'gn-[0-9]{1,10}'])]
final class MarketController
{
    public function __construct(
        private readonly MarketService $service,
        private readonly \App\Market\MarketActivity $activity,
        private readonly CaptainPin $pin,
        #[Target('coastal_market.limiter')] private readonly RateLimiterFactoryInterface $limiter,
    ) {
    }

    #[Route('/market-book', methods: ['GET'])]
    public function book(#[CurrentUser] ?User $user, Request $request, \App\Market\MarketBook $book, \App\Settings\GameSettings $settings, \Psr\Clock\ClockInterface $clock): JsonResponse
    {
        $port = $request->query->get('port');
        if (null !== $port && 1 !== preg_match('/^gn-[0-9]{1,10}$/D', $port)) {
            return ApiError::response('invalid_ports', 'Select one port.', 422);
        }
        if (null === $user && !$settings->guestPlayEnabled()) {
            return ApiError::response('guest_play_closed', 'Guest play is closed.', 403);
        }
        $id = $user?->getId();
        if (!$this->limiter->create(null === $id ? 'guest:'.$request->getSession()->getId() : 'user:'.$id)->consume()->isAccepted()) {
            return ApiError::response('busy', 'Please wait before refreshing.', 429);
        }

        return new JsonResponse(['serverTimeMs' => (int) $clock->now()->format('Uv'), 'entries' => (object) $book->publicEntries($id, $port)], headers: ['Cache-Control' => 'private, no-store']);
    }

    #[Route('/markets/product/{commodity}', name: 'api_market_product', methods: ['GET'])]
    public function product(#[CurrentUser] User $user, string $commodity, Request $request, #[MapQueryString] ProductRequest $query = new ProductRequest()): JsonResponse
    {
        return $this->respond($user, $request, fn (int $id, ?int $captain) => ['offers' => $this->service->productFor($id, $captain, $commodity, $query->portIds())]);
    }

    #[Route('/markets/product/{commodity}/survey', name: 'api_market_product_survey', methods: ['GET'])]
    public function productSurvey(#[CurrentUser] User $user, string $commodity, Request $request): JsonResponse
    {
        return $this->respond($user, $request, fn (int $id, ?int $captain) => ['offers' => $this->service->productFor($id, $captain, $commodity)]);
    }

    #[Route('/markets/history/{commodity}', name: 'api_market_history', methods: ['GET'])]
    public function history(): JsonResponse
    {
        return ApiError::response('market_fog', 'Price history is unavailable in the market book.', 403);
    }

    #[Route('/markets/{port}/leads', name: 'api_market_leads', methods: ['GET'])]
    public function leads(#[CurrentUser] User $user, string $port, Request $request): JsonResponse
    {
        return $this->respond($user, $request, fn (int $id, ?int $captainId) => ['leads' => $this->service->leads($id, $captainId, $port)]);
    }

    #[Route('/markets/{port}', name: 'api_market', methods: ['GET'])]
    public function view(#[CurrentUser] User $user, string $port, Request $request): JsonResponse
    {
        return $this->market($user, $port, $request);
    }

    #[Route('/markets/{port}', name: 'api_market_trade', methods: ['POST'])]
    public function trade(#[CurrentUser] User $user, string $port, Request $request, #[MapRequestPayload] OrderRequest $body): JsonResponse
    {
        return $this->market($user, $port, $request, $body);
    }

    #[Route('/bank', methods: ['GET'])]
    public function bank(#[CurrentUser] User $user, Request $request, FleetBank $bank, CaptainQuery $query, \Psr\Clock\ClockInterface $clock): JsonResponse
    {
        return $this->respond($user, $request, fn (int $id, ?int $captain) => $bank->statement($id, $captain, $query) + ['serverTimeMs' => (int) $clock->now()->format('Uv')]);
    }

    #[Route('/bank/{side}', requirements: ['side' => 'deposit|withdraw'], methods: ['POST'])]
    public function transfer(#[CurrentUser] User $user, Request $request, string $side): JsonResponse
    {
        return $this->respond($user, $request, function (int $id, ?int $captain) use ($request, $side) {
            $body = JsonBody::object($request, ['commandId', 'amountMinor', 'epoch']);
            $key = CommandInput::commandKey($body['commandId'] ?? null);
            $amount = CommandInput::amountMinor($body['amountMinor'] ?? null);
            $epoch = $body['epoch'] ?? null;
            if (null === $key || null === $amount || !\is_int($epoch)) {
                throw new MarketRefusal('invalid_order', 'Check the bank request.', 422);
            }

            return ['receipt' => $this->service->bank($id, $captain, $side, $key, $amount, $epoch)];
        });
    }

    /** @param callable(int, ?int): array<string,mixed> $action */
    private function respond(User $user, Request $request, callable $action): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        if (!$this->limiter->create('user:'.$id)->consume()->isAccepted()) {
            return ApiError::response('busy', 'Please wait before refreshing.', 429);
        }
        try {
            $captainId = $this->pin->fromRequest($request, $id);

            $result = $action($id, $captainId);
            if ($request->isMethod('GET')) {
                if (isset($result['board']) || isset($result['leads'])) {
                    $this->activity->record($id, 'desk');
                } elseif (isset($result['offers'])) {
                    $this->activity->record($id, 'survey');
                }
            }

            return new JsonResponse($result, headers: ['Cache-Control' => 'private, no-store']);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode(), extra: $e->extra);
        }
    }

    private function market(User $user, string $port, Request $request, ?OrderRequest $order = null): JsonResponse
    {
        return $this->respond($user, $request, function (int $id, ?int $captainId) use ($port, $order, $request) {
            $receipt = null;
            if (null !== $order) {
                $key = CommandInput::commandKey($order->commandId);
                $params = $order->order(array_keys($request->toArray()));
                if (null === $key || null === $params) {
                    throw new MarketRefusal('invalid_order', 'Check the market order.', 422);
                }
                $receipt = $this->service->trade($id, $captainId, $port, $key, $params);
            }

            return ['board' => $this->service->board($id, $captainId, $port), 'receipt' => $receipt];
        });
    }
}
