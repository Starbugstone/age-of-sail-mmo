<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainView;
use App\Economy\CommandInput;
use App\Economy\CommandOutcome;
use App\Economy\EconomyService;
use App\Economy\InvalidInput;
use App\Economy\Rejection;
use App\Economy\Rules\TradeSide;
use App\Economy\Rules\TransferDirection;
use App\Economy\RulesVersion;
use App\Economy\TradeCommand;
use App\Economy\TransferCommand;
use App\Economy\YardOrderCommand;
use App\Entity\User;
use App\Http\JsonBody;
use App\Http\RateLimits;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Trades, entrepôt transfers and shipyard orders of the signed-in player's captain
 * (docs/api.md#economy). Commands carry intents only; prices, totals and the berth are the
 * server's. The economy_command limiter runs before any row lock.
 */
#[Route('/api/v1/economy')]
#[IsGranted('ROLE_USER')]
final class EconomyController
{
    private const KEY_MESSAGE = 'Send a command id of 16 to 64 letters, digits, - or _.';

    public function __construct(
        private readonly EconomyService $economy,
        private readonly CaptainCatalog $catalog,
        private readonly RulesVersion $rules,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('/trades', name: 'api_economy_trade', methods: ['POST'])]
    public function trade(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->economyCommand($userId);
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['commandId', 'settlementId', 'side', 'commodityId', 'quantity', 'limitTotalMinor']);
        $errors = [];
        $commandId = self::field($errors, 'commandId', CommandInput::commandKey($body['commandId'] ?? null), self::KEY_MESSAGE);
        $settlementId = self::field($errors, 'settlementId', CommandInput::catalogId($body['settlementId'] ?? null), 'Send a settlement id.');
        $side = self::field($errors, 'side', \is_string($body['side'] ?? null) ? TradeSide::tryFrom($body['side']) : null, 'Send "buy" or "sell".');
        $commodityId = self::field($errors, 'commodityId', CommandInput::catalogId($body['commodityId'] ?? null), 'Send a commodity id.');
        $quantity = self::field($errors, 'quantity', CommandInput::quantity($body['quantity'] ?? null), \sprintf('Send a whole number from 1 to %d.', CommandInput::QUANTITY_MAX));
        $limit = self::limit($errors, $body, 'limitTotalMinor');
        if ([] !== $errors || null === $commandId || null === $settlementId || null === $side || null === $commodityId || null === $quantity) {
            throw new InvalidInput($errors);
        }
        if (null === $this->catalog->settlement($settlementId)) {
            return self::rejection(Rejection::invalid('unknown_settlement', 'There is no harbour by that name.'));
        }
        if (null === $this->catalog->commodity($commodityId)) {
            return self::rejection(Rejection::invalid('unknown_commodity', 'That commodity is not traded here.'));
        }

        return $this->respond($this->economy->run($userId, $commandId, new TradeCommand($settlementId, $side, $commodityId, $quantity, $limit)));
    }

    #[Route('/transfers', name: 'api_economy_transfer', methods: ['POST'])]
    public function transfer(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->economyCommand($userId);
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['commandId', 'direction', 'commodityId', 'quantity']);
        $errors = [];
        $commandId = self::field($errors, 'commandId', CommandInput::commandKey($body['commandId'] ?? null), self::KEY_MESSAGE);
        $direction = self::field($errors, 'direction', \is_string($body['direction'] ?? null) ? TransferDirection::tryFrom($body['direction']) : null, 'Send "deposit" or "withdraw".');
        $commodityId = self::field($errors, 'commodityId', CommandInput::catalogId($body['commodityId'] ?? null), 'Send a commodity id.');
        $quantity = self::field($errors, 'quantity', CommandInput::quantity($body['quantity'] ?? null), \sprintf('Send a whole number from 1 to %d.', CommandInput::QUANTITY_MAX));
        if ([] !== $errors || null === $commandId || null === $direction || null === $commodityId || null === $quantity) {
            throw new InvalidInput($errors);
        }
        if (null === $this->catalog->commodity($commodityId)) {
            return self::rejection(Rejection::invalid('unknown_commodity', 'That commodity is not stored here.'));
        }

        return $this->respond($this->economy->run($userId, $commandId, new TransferCommand($direction, $commodityId, $quantity)));
    }

    #[Route('/shipyard/orders', name: 'api_economy_yard_order', methods: ['POST'])]
    public function yardOrder(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->economyCommand($userId);
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['commandId', 'itemId', 'limitPriceMinor']);
        $errors = [];
        $commandId = self::field($errors, 'commandId', CommandInput::commandKey($body['commandId'] ?? null), self::KEY_MESSAGE);
        $itemId = self::field($errors, 'itemId', CommandInput::catalogId($body['itemId'] ?? null), 'Send a hull or outfit id.');
        $limit = self::limit($errors, $body, 'limitPriceMinor');
        if ([] !== $errors || null === $commandId || null === $itemId) {
            throw new InvalidInput($errors);
        }
        if (null === $this->catalog->itemPrice($itemId)) {
            return self::rejection(Rejection::invalid('unknown_item', 'The shipyard does not sell that.'));
        }

        return $this->respond($this->economy->run($userId, $commandId, new YardOrderCommand($itemId, $limit)));
    }

    #[Route('/receipts', name: 'api_economy_receipts', methods: ['GET'])]
    public function receipts(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = self::id($user);
        $this->limits->captainRead($userId);
        $before = $request->query->get('before');
        $limit = $request->query->get('limit');
        $errors = [];
        if (null !== $before && 1 !== preg_match('/^[1-9][0-9]{0,17}$/D', $before)) {
            $errors['before'] = 'Send a receipt id.';
        }
        if (null !== $limit && 1 !== preg_match('/^(?:[1-9]|[1-4][0-9]|50)$/D', $limit)) {
            $errors['limit'] = \sprintf('Send a whole number from 1 to %d.', EconomyService::RECEIPTS_MAX);
        }
        if ([] !== $errors) {
            throw new InvalidInput($errors);
        }

        return new JsonResponse($this->economy->receipts($userId, null === $before ? null : (int) $before, null === $limit ? 20 : (int) $limit));
    }

    /**
     * @template T
     *
     * @param array<string, string> $errors
     * @param T|null                $value
     *
     * @return T|null
     */
    private static function field(array &$errors, string $name, mixed $value, string $message): mixed
    {
        if (null === $value) {
            $errors[$name] = $message;
        }

        return $value;
    }

    /**
     * An optional price limit: absent or null means none.
     *
     * @param array<string, string> $errors
     * @param array<string, mixed>  $body
     */
    private static function limit(array &$errors, array $body, string $name): ?int
    {
        if (null === ($body[$name] ?? null)) {
            return null;
        }

        return self::field($errors, $name, CommandInput::amountMinor($body[$name]), 'Send a whole number of soldi, or leave it out.');
    }

    private function rulesChanged(Request $request): ?JsonResponse
    {
        $rejection = $this->rules->check($request->headers->get(RulesVersion::HEADER));

        return null === $rejection ? null : self::rejection($rejection);
    }

    private function respond(CommandOutcome $outcome): JsonResponse
    {
        $captain = CaptainView::of($outcome->state, $this->catalog);
        if (null !== $outcome->rejection) {
            return self::rejection($outcome->rejection, $captain);
        }

        return new JsonResponse(['receipt' => $outcome->receipt, 'replayed' => $outcome->replayed, 'captain' => $captain]);
    }

    /** @param array<string, mixed>|null $captain */
    private static function rejection(Rejection $rejection, ?array $captain = null): JsonResponse
    {
        $body = ['error' => ['code' => $rejection->code, 'message' => $rejection->message, ...$rejection->details]];
        if (null !== $captain) {
            $body['captain'] = $captain;
        }

        return new JsonResponse($body, $rejection->status);
    }

    private static function id(User $user): int
    {
        return $user->getId() ?? throw new \LogicException('Only stored accounts have a captain.');
    }
}
