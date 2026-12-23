<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Company\Officers;
use App\Company\Wardroom;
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

/** The tab captain's officers. See docs/api.md#ships-company. */
#[IsGranted('ROLE_USER')]
#[Route('/api/v1/captain/company')]
final class CompanyController
{
    public function __construct(
        private readonly Wardroom $wardroom,
        private readonly Officers $officers,
        private readonly CaptainPin $pin,
        #[Target('coastal_market.limiter')] private readonly RateLimiterFactoryInterface $limiter,
    ) {
    }

    #[Route('', name: 'api_company', methods: ['GET'])]
    public function read(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, function (int $id) use ($request): array {
            $captain = $this->pin->current($request, $id);

            return ['company' => null === $captain ? null : $this->wardroom->read($captain)];
        });
    }

    #[Route('', name: 'api_company_order', methods: ['POST'])]
    public function order(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, function (int $id) use ($request): array {
            try {
                $body = JsonBody::object($request, ['commandId', 'epoch', 'action', 'officer', 'fork', 'total']);
            } catch (InvalidInput) {
                $body = [];
            }
            $commandId = CommandInput::commandKey($body['commandId'] ?? null);
            ['action' => $action, 'officer' => $officer, 'fork' => $fork, 'total' => $total, 'epoch' => $epoch] = $body + ['action' => null, 'officer' => '', 'fork' => 0, 'total' => 0, 'epoch' => null];
            if (null === $commandId || !\is_int($epoch) || $epoch < 1 || !\in_array($action, Wardroom::ACTIONS, true)
                || !\is_string($officer) || ('pay' === $action ? '' !== $officer : !isset($this->officers->all[$officer]))
                || !\in_array($fork, [0, 1], true) || !\is_int($total) || $total < 0 || $total > 1_000_000_000) {
                throw new MarketRefusal('invalid_order', 'Check the order.', 422);
            }

            return ['receipt' => $this->wardroom->order($id, $this->pin->fromRequest($request, $id), $commandId, compact('action', 'officer', 'fork', 'total', 'epoch'))];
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
