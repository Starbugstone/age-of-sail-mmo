<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Economy\InvalidInput;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\JsonBody;
use App\Http\RateLimits;
use App\Market\MarketMoves;
use App\Market\MarketRefusal;
use Psr\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The market moves feed for the game (docs/api.md#market-moves). The game reads it when it opens
 * and about once a minute, never on the movement poll. The paths sit under /api/v1/markets/ so a
 * tab's X-Maestrale-Captain header reaches them (docs/captains.md#tabs).
 */
#[IsGranted('ROLE_USER')]
final class MarketMovesController
{
    public function __construct(
        private readonly MarketMoves $moves,
        private readonly \App\Settings\GameSettings $settings,
        private readonly CaptainStore $captains,
        private readonly CaptainPin $pin,
        private readonly RateLimits $limits,
        private readonly ClockInterface $clock,
    ) {
    }

    /** `?away=1` adds the "while you were away" summary, which the game asks for once when it opens. */
    #[Route('/api/v1/markets/moves', name: 'api_market_moves', methods: ['GET'])]
    public function feed(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = $this->userId($user);
        $this->limits->marketMoves($userId);
        try {
            $captainId = $this->pin->fromRequest($request, $userId) ?? $this->captains->activeId($userId);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        }
        $fog = $this->settings->marketFog();
        $mine = null;
        if (null !== $captainId) {
            $mine = $this->moves->mine($captainId);
            if (!$fog && '1' === $request->query->get('away')) {
                $away = $this->moves->away($captainId, $mine['seenId'], array_values(array_unique([...$mine['carried'], ...$mine['watch']])));
                $mine['away'] = ['entries' => $this->moves->present($away['entries'], $captainId), 'more' => $away['more']];
            }
        }

        return new JsonResponse([
            'moves' => $fog ? [] : $this->moves->present($this->moves->recent(), $captainId),
            'mine' => $mine,
            'limits' => ['watch' => MarketMoves::WATCH_LIMIT, 'thresholdBp' => MarketMoves::THRESHOLD_BP],
            'serverTimeMs' => (int) $this->clock->now()->format('Uv'),
        ], headers: ['Cache-Control' => 'private, no-store']);
    }

    /**
     * Regional market events that have started and are in force or ended in the last week, for
     * the board's notes and the price chart. Pure: computed from the schedule, no database read.
     */
    #[Route('/api/v1/markets/events', name: 'api_market_events', methods: ['GET'])]
    public function events(#[CurrentUser] User $user): JsonResponse
    {
        $this->limits->marketMoves($this->userId($user));
        $now = $this->clock->now();

        return new JsonResponse(['events' => $this->moves->events($now), 'serverTimeMs' => (int) $now->format('Uv')], headers: ['Cache-Control' => 'private, no-store']);
    }

    /** Replaces the tab captain's watched goods: `{"goods": ["grain", "salt"]}`. */
    #[Route('/api/v1/markets/watch', name: 'api_market_watch', methods: ['PUT'])]
    public function watch(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = $this->userId($user);
        $this->limits->marketMoves($userId);
        $goods = JsonBody::object($request, ['goods'])['goods'] ?? null;
        if (!\is_array($goods) || !array_is_list($goods) || \count($goods) > 64 || [] !== array_filter($goods, static fn (mixed $g): bool => !\is_string($g) || \strlen($g) > 32)) {
            throw InvalidInput::field('goods', 'Send a list of commodity ids.');
        }
        /** @var list<string> $goods */
        $captainId = $this->captain($request, $userId);
        if ($captainId instanceof JsonResponse) {
            return $captainId;
        }
        try {
            $this->moves->watch($captainId, $goods);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode());
        }

        return new JsonResponse(['mine' => $this->moves->mine($captainId)], headers: ['Cache-Control' => 'private, no-store']);
    }

    /** Moves the seen mark to `{"throughId": 123}`, the newest entry the player was shown. */
    #[Route('/api/v1/markets/moves/seen', name: 'api_market_moves_seen', methods: ['POST'])]
    public function seen(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = $this->userId($user);
        $this->limits->marketMoves($userId);
        $through = JsonBody::object($request, ['throughId'])['throughId'] ?? null;
        if (!\is_int($through) || $through < 1) {
            throw InvalidInput::field('throughId', 'Send the id of the newest entry shown.');
        }
        $captainId = $this->captain($request, $userId);
        if ($captainId instanceof JsonResponse) {
            return $captainId;
        }
        $this->moves->markSeen($captainId, $through);

        return new JsonResponse(['seenId' => $this->moves->mine($captainId)['seenId']], headers: ['Cache-Control' => 'private, no-store']);
    }

    private function userId(User $user): int
    {
        return $user->getId() ?? throw new \LogicException('Only stored accounts read the feed.');
    }

    private function captain(Request $request, int $userId): int|JsonResponse
    {
        try {
            $id = $this->pin->fromRequest($request, $userId) ?? $this->captains->activeId($userId);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        }

        return $id ?? ApiError::response('no_captain', 'Commission a captain first.', 409);
    }
}
