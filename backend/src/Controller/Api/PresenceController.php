<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\User;
use App\Http\ApiError;
use App\Http\RateLimits;
use App\Presence\PresenceReport;
use App\Presence\PresenceRules;
use App\Presence\PresenceService;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

/**
 * Interim heartbeat: the client reports where it is so administrators can see players on the
 * world view. The answer carries server time and the next poll delay. No gameplay rule reads
 * the reported position. See docs/api.md#interim-presence-reports.
 */
final class PresenceController
{
    public function __construct(
        private readonly PresenceService $presence,
        private readonly PresenceRules $rules,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('/api/v1/presence/sync', name: 'api_presence_sync', methods: ['POST'])]
    public function __invoke(#[CurrentUser] User $user, #[MapRequestPayload] PresenceReport $report): JsonResponse
    {
        $this->limits->presenceSync((int) $user->getId());
        $problem = $this->rules->check($report);
        if (null !== $problem) {
            return ApiError::response($problem, 'The reported position is not in a known scene.', Response::HTTP_UNPROCESSABLE_ENTITY);
        }
        $result = $this->presence->report($user, $report);

        return new JsonResponse([
            'outcome' => $result->outcome,
            'serverTimeMs' => $result->serverTimeMs,
            'leaseUntilMs' => $result->leaseUntilMs,
            'nextPollMs' => $result->nextPollMs,
        ]);
    }
}
