<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Admin\Stats;
use App\Settings\GameSettings;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
final class DashboardController extends AbstractController
{
    #[Route('/admin', name: 'admin_dashboard', methods: ['GET'])]
    public function __invoke(Stats $stats, GameSettings $settings): Response
    {
        $activity = $stats->dailyActivity();
        $max = max(1, ...array_map(static fn (array $d): int => max($d['signups'], $d['players']), $activity));

        return $this->render('admin/dashboard.html.twig', [
            'stats' => $stats->overview(),
            'activity' => $activity,
            'activity_max' => $max,
            'samples' => $stats->onlineSamples(),
            'guest_play' => $settings->guestPlayEnabled(),
        ]);
    }
}
