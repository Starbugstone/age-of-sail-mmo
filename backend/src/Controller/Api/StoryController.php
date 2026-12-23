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
use App\Http\RateLimits;
use App\Market\MarketRefusal;
use App\Story\StoryBook;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** What a captain decides, finds and puts on the ship. The answers carry `story` (docs/api.md#stories). */
#[IsGranted('ROLE_USER')]
final class StoryController
{
    public function __construct(private readonly StoryBook $book, private readonly CaptainPin $pin, private readonly RateLimits $limits)
    {
    }

    #[Route('/api/v1/captain/story/choice', name: 'api_story_choice', methods: ['POST'])]
    public function choose(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, $request, ['commandId', 'epoch', 'encounter', 'choice'], function (int $id, int $captain, array $body): array {
            $command = CommandInput::commandKey($body['commandId'] ?? null);
            $encounter = CommandInput::catalogId($body['encounter'] ?? null);
            $choice = CommandInput::catalogId($body['choice'] ?? null);
            if (null === $command || null === $encounter || null === $choice) {
                throw self::invalid();
            }

            return ['receipt' => $this->book->choose($id, $captain, $command, ['epoch' => self::epoch($body), 'encounter' => $encounter, 'choice' => $choice])];
        });
    }

    #[Route('/api/v1/captain/story/finds', name: 'api_story_find', methods: ['POST'])]
    public function find(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, $request, ['epoch', 'sight'], function (int $id, int $captain, array $body): array {
            $sight = CommandInput::catalogId($body['sight'] ?? null) ?? throw self::invalid();
            $this->book->find($id, $captain, self::epoch($body), $sight);

            return ['sight' => $sight];
        });
    }

    #[Route('/api/v1/captain/story/dress', name: 'api_story_dress', methods: ['POST'])]
    public function dress(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        return $this->respond($user, $request, ['dress'], function (int $id, int $captain, array $body): array {
            if (!\is_array($body['dress'] ?? null)) {
                throw self::invalid();
            }
            $this->book->dress($id, $captain, $body['dress']);

            return ['dressed' => true];
        });
    }

    /** @param array<array-key,mixed> $body */
    private static function epoch(array $body): int
    {
        $epoch = $body['epoch'] ?? null;

        return \is_int($epoch) && $epoch > 0 ? $epoch : throw self::invalid();
    }

    private static function invalid(): MarketRefusal
    {
        return new MarketRefusal('invalid_order', 'Check the order.', 422);
    }

    /**
     * @param list<string>                                                 $fields
     * @param callable(int,int,array<array-key,mixed>):array<string,mixed> $action
     */
    private function respond(User $user, Request $request, array $fields, callable $action): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        $this->limits->story($id);
        try {
            $body = JsonBody::object($request, $fields);
        } catch (InvalidInput) {
            throw self::invalid();
        }
        try {
            return new JsonResponse($action($id, $this->pin->required($request, $id), $body), headers: ['Cache-Control' => 'private, no-store']);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        }
    }
}
