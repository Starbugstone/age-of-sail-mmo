<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Calling\Commissions;
use App\Economy\CommandInput;
use App\Economy\InvalidInput;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\JsonBody;
use App\Market\MarketRefusal;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** The tab captain's callings, commission in hand and a port's board. See docs/api.md#commissions. */
#[IsGranted('ROLE_USER')]
#[Route('/api/v1/captain/calling')]
final class CallingController
{
    private const MAX_TRAITS = 8;

    public function __construct(
        private readonly Commissions $commissions,
        private readonly CaptainPin $pin,
        #[Target('coastal_market.limiter')] private readonly RateLimiterFactoryInterface $limiter,
    ) {
    }

    #[Route('', name: 'api_calling', methods: ['GET'])]
    public function read(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, function (int $id) use ($request): array {
            $captain = $this->pin->current($request, $id);
            $port = $request->query->getString('port');

            return ['calling' => null === $captain ? null : $this->commissions->read($captain, '' === $port ? null : $port)];
        });
    }

    #[Route('', name: 'api_calling_order', methods: ['POST'])]
    public function order(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, function (int $id) use ($request): array {
            try {
                $body = JsonBody::object($request, ['commandId', 'epoch', 'action', 'offer', 'end', 'traits']);
            } catch (InvalidInput) {
                $body = [];
            }
            $commandId = CommandInput::commandKey($body['commandId'] ?? null);
            ['action' => $action, 'offer' => $offer, 'end' => $end, 'traits' => $traits, 'epoch' => $epoch] = $body + ['action' => null, 'offer' => '', 'end' => 0, 'traits' => [], 'epoch' => null];
            if (null === $commandId || !\is_int($epoch) || $epoch < 1 || !\in_array($action, Commissions::ACTIONS, true)
                || !\is_string($offer) || \strlen($offer) > 80 || !\in_array($end, [0, 1], true)
                || !\is_array($traits) || !array_is_list($traits) || \count($traits) > self::MAX_TRAITS || $traits !== array_filter($traits, \is_string(...))) {
                throw new MarketRefusal('invalid_order', 'Check the order.', 422);
            }

            return ['receipt' => $this->commissions->order($id, $this->pin->fromRequest($request, $id), $commandId, ['action' => $action, 'offer' => $offer, 'end' => $end, 'traits' => $traits, 'epoch' => $epoch])];
        });
    }

    /** @param callable(int): array<string,mixed> $action */
    private function respond(User $user, callable $action): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        if (!$this->limiter->create('user:'.$id)->consume()->isAccepted()) {
            return ApiError::response('busy', 'Please wait a moment.', 429);
        }

        return new JsonResponse($action($id), headers: ['Cache-Control' => 'private, no-store']);
    }
}
