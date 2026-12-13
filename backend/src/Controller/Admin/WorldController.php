<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Admin\GuestShipRemoval;
use App\Admin\MovementWorldView;
use App\Entity\User;
use App\Presence\PresenceService;
use App\Presence\PresenceStore;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Requirement\Requirement;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Live world view. The page polls players.json (client-reported presence) and ships.json
 * (server-approved movement plans) every few seconds, one request in flight, paused while the
 * tab is hidden; there is no push channel on shared hosting. The page evaluates each plan
 * locally at its estimate of server time.
 */
#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/world')]
final class WorldController extends AbstractController
{
    public const MAX_PLAYERS = 500;
    public const MAX_SHIPS = 500;
    public const REMOVE_TOKEN = 'admin-world-remove-guest';

    #[Route('', name: 'admin_world', methods: ['GET'])]
    public function page(): Response
    {
        return $this->render('admin/world.html.twig', ['poll_ms' => PresenceService::NEXT_POLL_MS, 'remove_token' => self::REMOVE_TOKEN]);
    }

    /** Removes a guest ship from the shared sea. CSRF-checked and audited; captains are refused. */
    #[Route('/ships/{actorId}/remove', name: 'admin_world_remove_guest', requirements: ['actorId' => Requirement::DIGITS], methods: ['POST'])]
    public function removeGuest(int $actorId, Request $request, #[CurrentUser] User $admin, GuestShipRemoval $removal): Response
    {
        if (!$this->isCsrfTokenValid(self::REMOVE_TOKEN, $request->getPayload()->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        $label = $removal->remove($actorId, $admin);
        if (null === $label) {
            $this->addFlash('error', 'No guest ship with that number is at sea.');
        } else {
            $this->addFlash('success', \sprintf('%s was removed from the shared sea.', $label));
        }

        return $this->redirectToRoute('admin_world');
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

    /** Ships with a live movement lease and the plan every browser evaluates for them. */
    #[Route('/ships.json', name: 'admin_world_ships', methods: ['GET'])]
    public function ships(MovementWorldView $movement, WorldMap $world, ClockInterface $clock): JsonResponse
    {
        $now = PresenceService::ms($clock->now());
        $ships = $movement->live(['sea:'.$world->region()['id']], $now, self::MAX_SHIPS + 1);
        $response = new JsonResponse([
            'serverTimeMs' => $now,
            'truncated' => \count($ships) > self::MAX_SHIPS,
            'ships' => \array_slice($ships, 0, self::MAX_SHIPS),
        ]);
        $response->headers->set('Cache-Control', 'no-store');

        return $response;
    }
}
