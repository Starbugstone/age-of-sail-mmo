<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Market\MarketRules;
use Doctrine\DBAL\Connection;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Readiness check used by the o2switch deployment controller (docs/deployment.md) and the
 * Docker healthcheck. The controller requires exactly {"status":"ok"} and an X-Release-Id
 * header naming the release it just activated; it writes that id to public/release.txt.
 * The query fails until the migrations have created the account table, and the check fails
 * while production lacks its market event seed (MarketRules::eventSeed), so such a release
 * never goes live.
 */
final class HealthController
{
    private const RELEASE_ID = '/^[a-f0-9]{40}-[0-9]{14}-[a-f0-9]{8}$/D';

    #[Route('/api/health', name: 'api_health', methods: ['GET'])]
    public function __invoke(
        Connection $db,
        LoggerInterface $logger,
        string $sharedDataDir,
        #[Autowire('%kernel.project_dir%/public/release.txt')] string $releaseFile,
        #[Autowire('%env(MARKET_EVENT_SEED)%')] string $marketEventSeed,
        #[Autowire('%kernel.environment%')] string $environment,
        #[Autowire('%env(bool:MARKET_EVENTS)%')] bool $marketEvents,
    ): JsonResponse {
        $headers = ['Cache-Control' => 'no-store'];
        $release = is_file($releaseFile) ? trim((string) file_get_contents($releaseFile)) : '';
        if (1 === preg_match(self::RELEASE_ID, $release)) {
            $headers['X-Release-Id'] = $release;
        }
        try {
            $db->fetchOne('SELECT 1 FROM user_account LIMIT 1');
            MarketRules::eventSeed($marketEventSeed, $environment, $marketEvents);
            foreach (['economy/coastal-markets.json', 'world/mediterranean/manifest.json', 'world/mediterranean/bands.bin'] as $file) {
                if (!is_readable($sharedDataDir.'/'.$file)) {
                    throw new \RuntimeException('Missing game data: '.$file);
                }
            }

            return new JsonResponse(['status' => 'ok'], 200, $headers);
        } catch (\Throwable $e) {
            $logger->error('Readiness check failed.', ['exception' => $e]);

            return new JsonResponse(['status' => 'unavailable'], 503, $headers);
        }
    }
}
