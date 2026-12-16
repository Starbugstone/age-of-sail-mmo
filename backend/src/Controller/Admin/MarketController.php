<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Entity\User;
use App\Market\MarketIndex;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/markets')]
final class MarketController extends AbstractController
{
    #[Route('', name: 'admin_markets', methods: ['GET'])]
    public function page(Request $request, WorldMap $world, PortMarket $markets, MarketRules $rules, ClockInterface $clock): Response
    {
        $id = $request->query->getString('port', 'gn-3164603');
        $port = $world->settlement($id) ?? throw $this->createNotFoundException();
        $towns = array_column($world->region()['settlements'], 'name', 'id');
        asort($towns, SORT_NATURAL | SORT_FLAG_CASE);
        $list = $markets->listings($id, $port['rank']);
        $quotes = [];
        foreach ($list as $key => $row) {
            $quotes[$key] = ['buy' => $rules->quote($row['line'], $row['stock'], true, 1), 'sell' => $rules->quote($row['line'], $row['stock'], false, 1)];
        }

        return $this->render('admin/markets.html.twig', ['towns' => $towns, 'port' => $port, 'listings' => $list, 'quotes' => $quotes, 'defaults' => $rules->lines($id, $port['rank'], $rules->tick($clock->now()->getTimestamp()))]);
    }

    #[Route('/{port}/{key}', name: 'admin_markets_save', requirements: ['port' => 'gn-[0-9]{1,10}', 'key' => '[a-z-]{1,32}'], methods: ['POST'])]
    public function save(string $port, string $key, Request $request, #[CurrentUser] User $admin, WorldMap $world, PortMarket $markets, MarketIndex $index): Response
    {
        $town = $world->settlement($port) ?? throw $this->createNotFoundException();
        $data = $request->getPayload();
        $rev = $data->getInt('revision', -1);
        $seen = $data->getInt('seen', -1);
        if (!$this->isCsrfTokenValid("market-$port-$key-$rev-$seen", $data->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        try {
            $markets->adjust($admin, $town, $key, $rev, $seen, $data->getInt('stock', -1), $data->getInt('target', -1), $data->getInt('price', -1), $data->getInt('recovery', -1), 'reset' === $data->getString('action'));
            // The index is a half-hourly snapshot; an admin edit rebuilds it at once.
            $this->addFlash('success', sprintf('Updated %s in %s.', str_replace('-', ' ', $key), $town['name']));
            if (!$index->forget()) {
                $this->addFlash('error', 'The map index could not be refreshed: it shows the old price until the next half hour.');
            }
        } catch (\DomainException $e) {
            $this->addFlash('error', $e->getMessage());
        }

        return $this->redirectToRoute('admin_markets', ['port' => $port]);
    }
}
