<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainService;
use App\Captain\CaptainView;
use App\Economy\CommandInput;
use App\Economy\CommandOutcome;
use App\Economy\InvalidInput;
use App\Economy\Rejection;
use App\Economy\RulesVersion;
use App\Entity\User;
use App\Http\JsonBody;
use App\Http\RateLimits;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The signed-in player's captain (docs/api.md#captain). Identity comes from the session only; no
 * body or query field names a user or captain. Rate limits run before any row lock.
 */
#[Route('/api/v1/captain')]
#[IsGranted('ROLE_USER')]
final class CaptainController
{
    public function __construct(
        private readonly CaptainService $captains,
        private readonly CaptainCatalog $catalog,
        private readonly RulesVersion $rules,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route('', name: 'api_captain_bootstrap', methods: ['GET'])]
    public function bootstrap(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $this->limits->captainRead(self::id($user));
        $known = $request->query->get('knownRevision');
        if (null !== $known && 1 !== preg_match('/^[0-9]{1,10}$/D', $known)) {
            throw InvalidInput::field('knownRevision', 'Send the revision as a whole number.');
        }

        return new JsonResponse($this->captains->bootstrap($user, null === $known ? null : (int) $known));
    }

    #[Route('', name: 'api_captain_create', methods: ['POST'])]
    public function create(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $this->limits->captainCreate(self::id($user));
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['look']);
        $outcome = $this->captains->create($user, $body['look'] ?? null);

        return $this->respond($outcome, $outcome->created ? Response::HTTP_CREATED : Response::HTTP_OK);
    }

    #[Route('/look', name: 'api_captain_look', methods: ['PUT'])]
    public function look(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $this->limits->captainWrite(self::id($user));
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['look']);

        return $this->respond($this->captains->setLook($user, $body['look'] ?? null));
    }

    #[Route('/guide', name: 'api_captain_guide', methods: ['PUT'])]
    public function guide(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $this->limits->captainWrite(self::id($user));
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['enabled']);
        $enabled = CommandInput::bool($body['enabled'] ?? null) ?? throw InvalidInput::field('enabled', 'Send true or false.');

        return $this->respond($this->captains->setGuide($user, $enabled));
    }

    /** INTERIM: the client's dock and undock claims (docs/decisions.md 2026-12-13). */
    #[Route('/berth', name: 'api_captain_berth', methods: ['POST'])]
    public function berth(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $this->limits->captainWrite(self::id($user));
        if (null !== $refused = $this->rulesChanged($request)) {
            return $refused;
        }
        $body = JsonBody::object($request, ['action', 'settlementId']);
        $action = $body['action'] ?? null;
        if ('undock' === $action) {
            if (\array_key_exists('settlementId', $body)) {
                throw InvalidInput::field('settlementId', 'Undock takes no settlement.');
            }

            return $this->respond($this->captains->undock($user));
        }
        if ('dock' !== $action) {
            throw InvalidInput::field('action', 'Send "dock" or "undock".');
        }
        $settlementId = CommandInput::catalogId($body['settlementId'] ?? null) ?? throw InvalidInput::field('settlementId', 'Send a settlement id.');
        if (null === $this->catalog->settlement($settlementId)) {
            return self::rejection(Rejection::invalid('unknown_settlement', 'There is no harbour by that name.'));
        }

        return $this->respond($this->captains->dock($user, $settlementId));
    }

    private function rulesChanged(Request $request): ?JsonResponse
    {
        $rejection = $this->rules->check($request->headers->get(RulesVersion::HEADER));

        return null === $rejection ? null : self::rejection($rejection);
    }

    private function respond(CommandOutcome $outcome, int $status = Response::HTTP_OK): JsonResponse
    {
        $captain = CaptainView::of($outcome->state, $this->catalog);
        if (null !== $outcome->rejection) {
            return self::rejection($outcome->rejection, $captain);
        }

        return new JsonResponse(['captain' => $captain], $status);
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
