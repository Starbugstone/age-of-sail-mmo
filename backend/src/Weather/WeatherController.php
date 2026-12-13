<?php

declare(strict_types=1);

namespace App\Weather;

use App\Http\ApiError;
use Psr\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Read-only regional weather and daylight for signed-in players. Reads the database only; the
 * weather provider is called by the scheduled refresh, never here.
 */
final class WeatherController
{
    public function __construct(
        private readonly RegionalWeather $weather,
        private readonly ClockInterface $clock,
    ) {
    }

    #[Route('/api/v1/weather/region', name: 'api_weather_region', methods: ['GET'])]
    #[IsGranted('ROLE_USER')]
    public function __invoke(Request $request): JsonResponse
    {
        $scene = $request->query->get('scene');
        $x = filter_var($request->query->get('x', '0'), \FILTER_VALIDATE_FLOAT);
        $z = filter_var($request->query->get('z', '0'), \FILTER_VALIDATE_FLOAT);
        if (!\is_string($scene) || '' === $scene || \strlen($scene) > 80 || false === $x || false === $z || !is_finite($x) || !is_finite($z)) {
            return ApiError::response('invalid_query', 'Give scene and finite x and z.', Response::HTTP_BAD_REQUEST);
        }
        $nowMs = (int) $this->clock->now()->format('Uv');
        try {
            $snapshot = $this->weather->atPosition($scene, $x, $z, $nowMs);
        } catch (\OutOfRangeException) {
            return ApiError::response('invalid_query', 'Position outside chart.', Response::HTTP_BAD_REQUEST);
        } catch (\InvalidArgumentException) {
            return ApiError::response('unknown_scene', 'There is no weather region for this scene.', Response::HTTP_NOT_FOUND);
        }

        return new JsonResponse([
            'serverTimeMs' => $nowMs,
            'weather' => $snapshot->toArray(),
        ]);
    }
}
