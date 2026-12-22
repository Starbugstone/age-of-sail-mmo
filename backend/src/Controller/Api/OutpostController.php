<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Economy\CommandInput;
use App\Economy\InvalidInput;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\JsonBody;
use App\Market\MarketRefusal;
use App\Market\OutpostService;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/** Provisions for forts, towers, lights and monasteries. See docs/api.md#outposts. */
#[Route('/api/v1/outposts', requirements: ['outpost' => '[a-z][a-z0-9-]{1,31}'])]
final class OutpostController
{
    public function __construct(
        private readonly OutpostService $service,
        private readonly CaptainPin $pin,
        #[Target('coastal_market.limiter')] private readonly RateLimiterFactoryInterface $limiter,
    ) {
    }

    #[Route('', name: 'api_outposts', methods: ['GET'])]
    public function sightings(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, $request, function (int $id): array {
            $seen = $this->service->sightings($id);

            return [...$seen, 'entries' => (object) $seen['entries']];
        });
    }

    #[Route('/{outpost}', name: 'api_outpost', methods: ['GET'])]
    public function view(#[CurrentUser] User $user, string $outpost, Request $request): JsonResponse
    {
        return $this->respond($user, $request, fn (int $id, ?int $captain): array => ['board' => $this->service->board($id, $captain, $outpost), 'receipt' => null]);
    }

    #[Route('/{outpost}', name: 'api_outpost_sell', methods: ['POST'])]
    public function sell(#[CurrentUser] User $user, string $outpost, Request $request): JsonResponse
    {
        return $this->respond($user, $request, function (int $id, ?int $captain) use ($outpost, $request): array {
            $fields = ['commandId', 'commodity', 'units', 'epoch', 'minTotal'];
            try {
                $body = JsonBody::object($request, $fields);
            } catch (InvalidInput) {
                $body = [];
            }
            $commandId = CommandInput::commandKey($body['commandId'] ?? null);
            $commodity = CommandInput::catalogId($body['commodity'] ?? null);
            $units = CommandInput::quantity($body['units'] ?? null);
            $minTotal = CommandInput::amountMinor($body['minTotal'] ?? null);
            $epoch = $body['epoch'] ?? null;
            if (null === $commandId || null === $commodity || null === $units || null === $minTotal || !\is_int($epoch) || $epoch < 1) {
                throw new MarketRefusal('invalid_order', 'Check the order.', 422);
            }
            $receipt = $this->service->sell($id, $captain, $outpost, $commandId, compact('commodity', 'units', 'epoch', 'minTotal'));

            return ['board' => $this->service->board($id, $captain, $outpost), 'receipt' => $receipt];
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
            return new JsonResponse($action($id, $this->pin->fromRequest($request, $id)), headers: ['Cache-Control' => 'private, no-store']);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode(), extra: $e->extra);
        }
    }
}
