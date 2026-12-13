<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/weather')]
final class WeatherMapController extends AbstractController
{
    public function __construct(
        private readonly string $sharedDataDir,
        #[Autowire('%app.weather.stale_grace_ms%')]
        private readonly int $staleGraceMs,
    ) {
    }

    #[Route('', name: 'admin_weather', methods: ['GET'])]
    public function page(): Response
    {
        return $this->render('admin/weather.html.twig');
    }

    #[Route('/coast.json', name: 'admin_weather_coast', methods: ['GET'])]
    public function coast(): BinaryFileResponse
    {
        return new BinaryFileResponse($this->sharedDataDir.'/world/mediterranean/coast.json', headers: ['Content-Type' => 'application/json'], public: false);
    }

    #[Route('/points.json', name: 'admin_weather_points', methods: ['GET'])]
    public function points(WeatherRegions $regions, WeatherStore $store, ClockInterface $clock): JsonResponse
    {
        $now = (int) $clock->now()->format('Uv');
        $rows = $store->latestSnapshots();
        $points = [];
        foreach ($regions->catalogue()->regions() as $region) {
            $row = $rows[$region->id] ?? null;
            $state = match (true) {
                null === $row => 'missing',
                'fallback' === $row['source'] => 'fallback',
                $row['stale'] || $now > $row['next_refresh_due_ms'] + $this->staleGraceMs => 'stale',
                default => 'fresh',
            };
            $points[] = ['id' => $region->id, 'name' => $region->name ?? $region->id, 'kind' => $region->kind,
                'lat' => $region->lat, 'lon' => $region->lon, 'timeZone' => $region->timeZone, 'state' => $state, 'data' => $row];
        }

        return new JsonResponse(['serverTimeMs' => $now, 'points' => $points], headers: ['Cache-Control' => 'no-store']);
    }
}
