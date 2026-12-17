<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Admin\FleetOrders;
use App\Entity\User;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use App\Presence\PresenceService;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/fleet')]
final class FleetController extends AbstractController
{
    public function __construct(private readonly Shipping $shipping, private readonly FleetOrders $orders, private readonly ClockInterface $clock)
    {
    }

    public const REGISTER_PAGE = 50;

    /** The fleet chart: every route by traffic, and the live ships of one selected route. */
    #[Route('', name: 'admin_fleet', methods: ['GET'])]
    public function list(Request $request): Response
    {
        $lanes = $this->shipping->catalogue();
        $npc = $request->query->getInt('npc');
        $ship = $npc ? $this->orders->find($npc) : null;
        if ($npc && null === $ship) {
            $this->addFlash('error', "No active ship has the number #$npc.");
        }
        $route = $ship['route'] ?? ($request->query->has('lane') ? $request->query->getInt('lane') : null);
        if (null !== $route && !isset($lanes[$route])) {
            throw $this->createNotFoundException();
        }
        $now = (int) $this->clock->now()->format('Uv');
        $query = trim($request->query->getString('q'));
        $counts = $this->orders->counts();

        return $this->render('admin/fleet.html.twig', [
            'query' => $query, 'matches' => $this->orders->search($query), 'lanes' => $lanes, 'route' => $route,
            'npc' => $ship['id'] ?? 0, 'ships' => null === $route ? [] : $this->orders->roster($route, $now), 'now' => $now,
            'total' => array_sum($counts), 'poll_ms' => PresenceService::NEXT_POLL_MS,
        ]);
    }

    /** Route lines and current ship counts for the chart. Static lines, two assignment reads. */
    #[Route('/routes.json', name: 'admin_fleet_routes', methods: ['GET'])]
    public function routes(Request $request): Response
    {
        $counts = $this->orders->counts();
        $routes = [];
        foreach ($this->shipping->catalogue() as $id => $lane) {
            $routes[] = ['id' => $id, 'circuit' => $lane['name'] ?? null, 'from' => $lane['from'], 'to' => $lane['to'], 'ships' => $counts[$id], 'line' => array_map(static fn (array $p) => [$p[0], $p[1]], $lane['line'])];
        }
        $response = new JsonResponse(['routes' => $routes]);
        $response->setEtag(md5((string) $response->getContent()));
        $response->setPrivate();
        $response->headers->addCacheControlDirective('no-cache');
        $response->isNotModified($request);

        return $response;
    }

    /** Every ship an administrator created, edited or removed, newest change first. */
    #[Route('/register', name: 'admin_fleet_register', methods: ['GET'])]
    public function register(Request $request): Response
    {
        $status = $request->query->getString('status', 'all');
        if (!\in_array($status, ['all', 'active', 'removed'], true)) {
            $status = 'all';
        }
        $page = max(1, min(10000, $request->query->getInt('page', 1)));
        $register = $this->orders->register($status, ($page - 1) * self::REGISTER_PAGE, self::REGISTER_PAGE);
        $pages = max(1, (int) ceil($register['total'] / self::REGISTER_PAGE));
        if ($page > $pages) {
            return $this->redirectToRoute('admin_fleet_register', ['status' => $status, 'page' => $pages]);
        }

        return $this->render('admin/fleet_register.html.twig', [
            'status' => $status, 'page' => $page, 'pages' => $pages, 'total' => $register['total'],
            'ships' => $register['ships'], 'lanes' => $this->shipping->catalogue(),
        ]);
    }

    #[Route('/positions.json', name: 'admin_fleet_positions', methods: ['GET'])]
    public function positions(Request $request): JsonResponse
    {
        $id = $request->query->getInt('npc');
        $ship = $id ? $this->orders->find($id) : null;
        if ($id && !$ship) {
            return new JsonResponse(['removed' => true], headers: ['Cache-Control' => 'no-store']);
        }
        $route = $ship['route'] ?? $request->query->getInt('lane', -1);
        $lane = $this->shipping->catalogue()[$route] ?? throw $this->createNotFoundException();
        $now = (int) $this->clock->now()->format('Uv');
        $ships = [];
        foreach ($this->orders->roster($route, $now) as $entry) {
            $ships[] = array_intersect_key($entry, array_flip(['id', 'name', 'hullId', 'faction', 'role', 'x', 'z', 'heading', 'knots', 'destination', 'goods', 'trades']));
        }

        return new JsonResponse(['serverTimeMs' => $now, 'route' => $route, 'circuit' => $lane['name'] ?? null, 'from' => $lane['from'], 'to' => $lane['to'], 'a' => $lane['a'], 'b' => $lane['b'], 'line' => $lane['line'], 'ships' => $ships], headers: ['Cache-Control' => 'no-store']);
    }

    #[Route('/ship', name: 'admin_fleet_ship', methods: ['GET'])]
    public function ship(Request $request, MerchantFleet $fleet): Response
    {
        $creating = !$request->query->has('id');
        $id = $creating ? random_int(FleetOrders::CUSTOM_MIN, FleetOrders::CUSTOM_MAX) : $request->query->getInt('id');
        $ship = $creating ? null : $this->orders->find($id);
        $route = $ship['route'] ?? $request->query->getInt('lane', 229);
        $lanes = $this->shipping->catalogue();
        if ((!$creating && null === $ship) || !isset($lanes[$route])) {
            $this->addFlash('error', 'Unknown ship or route. Check the ship number in the roster.');

            return $this->redirectToRoute('admin_fleet');
        }

        return $this->render('admin/merchant.html.twig', ['id' => $id, 'ship' => $ship, 'route' => $route, 'lanes' => $lanes, 'hulls' => $fleet->hulls()]);
    }

    #[Route('/ship', name: 'admin_fleet_save', methods: ['POST'])]
    public function save(Request $request, #[CurrentUser] User $admin): Response
    {
        $data = $request->getPayload();
        $id = $data->getInt('id');
        $rev = $data->getInt('revision', -1);
        $action = $data->getString('action');
        if (!$this->isCsrfTokenValid("merchant-$id-$rev-$action", $data->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        try {
            $route = $this->orders->change($admin, $id, $rev, $action, $data->getString('name'), $data->getString('hull'), $data->getInt('lane', -1), '1' === $data->getString('trades'));
            $this->addFlash('success', 'delete' === $action ? "Removed NPC #$id from the shared sea." : "Saved NPC #$id. Clients receive the change on their next sync.");

            return $this->redirectToRoute('admin_fleet', ['lane' => $route]);
        } catch (\DomainException $e) {
            $this->addFlash('error', $e->getMessage());

            return $this->redirectToRoute('admin_fleet_ship', 'create' === $action ? [] : ['id' => $id]);
        }
    }
}
