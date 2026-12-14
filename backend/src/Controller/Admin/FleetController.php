<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Admin\FleetOrders;
use App\Entity\User;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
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

    #[Route('', name: 'admin_fleet', methods: ['GET'])]
    public function list(Request $request): Response
    {
        $route = $request->query->getInt('lane', 229);
        $lanes = $this->shipping->catalogue();
        if (!isset($lanes[$route])) {
            throw $this->createNotFoundException();
        }
        $now = (int) $this->clock->now()->format('Uv');

        $query = trim($request->query->getString('q'));

        return $this->render('admin/fleet.html.twig', ['query' => $query, 'matches' => $this->orders->search($query), 'lanes' => $lanes, 'route' => $route, 'ships' => $this->orders->roster($route, $now), 'now' => $now]);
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
            $ships[] = array_intersect_key($entry, array_flip(['id', 'name', 'hullId', 'x', 'z', 'heading', 'knots', 'destination', 'goods']));
        }

        return new JsonResponse(['serverTimeMs' => $now, 'route' => $route, 'from' => $lane['from'], 'to' => $lane['to'], 'line' => $lane['line'], 'ships' => $ships], headers: ['Cache-Control' => 'no-store']);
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
