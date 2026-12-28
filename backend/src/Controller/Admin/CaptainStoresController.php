<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Admin\CaptainStores;
use App\Entity\User;
use App\Market\MarketRefusal;
use Symfony\Bridge\Doctrine\Attribute\MapEntity;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Requirement\Requirement;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** A captain's silver and hold, set by an administrator. */
#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/users/{id}/captains/{captain}', requirements: ['id' => Requirement::DIGITS, 'captain' => Requirement::DIGITS])]
final class CaptainStoresController extends AbstractController
{
    public function __construct(private readonly CaptainStores $stores)
    {
    }

    #[Route('', name: 'admin_captain_stores', methods: ['GET'])]
    public function show(#[MapEntity(id: 'id')] User $user, int $captain): Response
    {
        return $this->render('admin/captain_stores.html.twig', [
            'user' => $user,
            'captain' => $this->stores->view((int) $user->getId(), $captain) ?? throw $this->createNotFoundException(),
        ]);
    }

    #[Route('', name: 'admin_captain_stores_save', methods: ['POST'])]
    public function save(#[MapEntity(id: 'id')] User $user, int $captain, Request $request, #[CurrentUser] User $admin): Response
    {
        $data = $request->getPayload();
        $seen = $data->getInt('revision', -1);
        if (!$this->isCsrfTokenValid("captain-stores-$captain-$seen", $data->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        $hold = [];
        foreach ($data->all('hold') as $good => $units) {
            // PHP turns a numeric field name into an integer, and no good has one.
            $hold[\is_string($good) ? $good : 'number '.$good] = self::whole($units);
        }
        try {
            $changed = $this->stores->set($admin, $user, $captain, $seen, self::minor($data->getString('purse')), $hold);
            $this->addFlash('success', $changed ? 'Silver and hold saved.' : 'Nothing to change.');
        } catch (MarketRefusal $e) {
            if (404 === $e->getCode()) {
                throw $this->createNotFoundException();
            }
            $this->addFlash('error', $e->getMessage());
            $view = 503 === $e->getCode() ? $this->stores->view((int) $user->getId(), $captain) : null;
            if (null !== $view) {
                // Trying again can help, so keep what was typed and the revision it was typed for.
                $view['goods'] = array_map(static fn (array $good): array => [...$good, 'units' => max(0, $hold[$good['id']] ?? $good['units'])], $view['goods']);

                return $this->render('admin/captain_stores.html.twig', [
                    'user' => $user,
                    'captain' => [...$view, 'revision' => $seen, 'purseMinor' => self::minor($data->getString('purse'))],
                ], new Response(status: 422));
            }
        }

        return $this->redirectToRoute('admin_captain_stores', ['id' => $user->getId(), 'captain' => $captain]);
    }

    /** Silver as typed ("300", "300.5", "300.50") in soldi, or -1, which CaptainStores refuses. */
    private static function minor(string $value): int
    {
        return 1 === preg_match('/^([0-9]{1,11})(?:\.([0-9]{1,2}))?$/D', trim($value), $m) ? 100 * (int) $m[1] + (int) str_pad($m[2] ?? '', 2, '0') : -1;
    }

    private static function whole(mixed $value): int
    {
        return \is_string($value) && 1 === preg_match('/^[0-9]{1,10}$/D', trim($value)) ? (int) trim($value) : -1;
    }
}
