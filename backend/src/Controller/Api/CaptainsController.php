<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRoster;
use App\Captain\CaptainStore;
use App\Entity\User;
use App\Http\RateLimits;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The account's captains for the game (docs/api.md#captains): which one it sails and where to
 * choose another. Read-only; commissioning and switching happen on the captains page.
 */
#[IsGranted('ROLE_USER')]
final class CaptainsController
{
    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainRoster $roster,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('/api/v1/captains', name: 'api_captains', methods: ['GET'])]
    public function list(#[CurrentUser] User $user): JsonResponse
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        $this->limits->captainRead($userId);
        $active = $this->store->activeId($userId);
        $captains = array_map(static fn (array $c): array => [
            'id' => $c['id'],
            'name' => $c['name'],
            'active' => $c['id'] === $active,
        ], $this->store->listForUser($userId));

        return new JsonResponse([
            'activeCaptainId' => $active,
            'limit' => $this->roster->limitFor($user),
            'captains' => $captains,
            'links' => ['captains' => '/account/captains'],
        ]);
    }
}
