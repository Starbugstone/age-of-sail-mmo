<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Presence\PresenceService;
use App\Presence\PresenceStore;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Live world view. The page polls players.json every few seconds (one request in flight,
 * paused while the tab is hidden); there is no push channel on shared hosting.
 */
#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/world')]
final class WorldController extends AbstractController
{
    public const MAX_PLAYERS = 500;

    #[Route('', name: 'admin_world', methods: ['GET'])]
    public function page(): Response
    {
        return $this->render('admin/world.html.twig', ['poll_ms' => PresenceService::NEXT_POLL_MS]);
    }

    /** Static chart data: coastlines, shallows, settlements and named places. */
    #[Route('/map.json', name: 'admin_world_map', methods: ['GET'])]
    public function map(WorldMap $world, Request $request): Response
    {
        $response = new JsonResponse(['region' => $world->region(), ...$world->chart()]);
        $response->setEtag(md5((string) $response->getContent()));
        $response->setPrivate();
        $response->isNotModified($request);

        return $response;
    }

    #[Route('/players.json', name: 'admin_world_players', methods: ['GET'])]
    public function players(PresenceStore $presence, ClockInterface $clock): JsonResponse
    {
        $now = PresenceService::ms($clock->now());
        $players = $presence->live($now, self::MAX_PLAYERS + 1);
        $response = new JsonResponse([
            'serverTimeMs' => $now,
            'truncated' => \count($players) > self::MAX_PLAYERS,
            'players' => \array_slice($players, 0, self::MAX_PLAYERS),
        ]);
        $response->headers->set('Cache-Control', 'no-store');

        return $response;
    }
}
