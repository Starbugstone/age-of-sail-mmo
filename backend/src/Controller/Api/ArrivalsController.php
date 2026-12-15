<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\User;
use App\Http\RateLimits;
use App\Movement\PortArrivals;
use Psr\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Expected NPC trader arrivals per port for the chart (docs/api.md#expected-arrivals). The same
 * cached board for every captain; the movement poll never carries it.
 */
#[IsGranted('ROLE_USER')]
final class ArrivalsController
{
    public function __construct(
        private readonly PortArrivals $arrivals,
        private readonly RateLimits $limits,
        private readonly ClockInterface $clock,
    ) {
    }

    #[Route('/api/v1/arrivals', name: 'api_arrivals', methods: ['GET'])]
    public function board(#[CurrentUser] User $user): JsonResponse
    {
        $this->limits->portArrivals($user->getId() ?? throw new \LogicException('Account required.'));
        $now = (int) $this->clock->now()->format('Uv');

        // Like every API answer it is no-store (ResponseHeaders); the browser keeps it until nextMs.
        return new JsonResponse(['serverTimeMs' => $now, ...$this->arrivals->board($now)]);
    }
}
