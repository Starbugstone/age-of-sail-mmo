<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Component\Routing\RouterInterface;

/** Every API route outside /api/v1/auth/ and /api/health refuses an anonymous request with 401. */
final class ApiRouteScanTest extends WebCase
{
    public function testEveryNonPublicApiRouteNeedsASession(): void
    {
        /** @var RouterInterface $router */
        $router = static::getContainer()->get('router');
        $checked = [];
        foreach ($router->getRouteCollection() as $name => $route) {
            $path = $route->getPath();
            if (!str_starts_with($path, '/api/') || str_starts_with($path, '/api/v1/auth/') || '/api/health' === $path) {
                continue;
            }
            // A sample value each placeholder's requirement accepts, so the route matches (e.g. port gn-1).
            $path = (string) preg_replace_callback('/\{([^}]+)\}/', static function (array $m) use ($route): string {
                $requirement = $route->getRequirement($m[1]);
                foreach (['1', 'gn-1', 'a', 'down', 'deposit', '0123456789abcdef0123456789abcdef'] as $sample) {
                    if (null === $requirement || 1 === preg_match('#^(?:'.$requirement.')$#', $sample)) {
                        return $sample;
                    }
                }
                self::fail('No sample value for {'.$m[1].'} in '.$route->getPath());
            }, $path);
            foreach ($route->getMethods() ?: ['GET'] as $method) {
                $this->client->request($method, $path, server: ['CONTENT_TYPE' => 'application/json'], content: '{}');
                self::assertResponseStatusCodeSame(401, $method.' '.$path.' ('.$name.')');
                self::assertSame('unauthenticated', $this->errorCode());
                $checked[] = $method.' '.$path;
            }
        }
        foreach (['GET /api/v1/captain', 'POST /api/v1/captain', 'PUT /api/v1/captain/look', 'PUT /api/v1/captain/guide', 'GET /api/v1/captain/log', 'POST /api/v1/captain/story/choice', 'POST /api/v1/captain/story/finds', 'POST /api/v1/captain/story/dress', 'GET /api/v1/markets/gn-1', 'POST /api/v1/markets/gn-1', 'GET /api/v1/outposts', 'GET /api/v1/outposts/gn-1', 'POST /api/v1/outposts/gn-1', 'GET /api/v1/me', 'GET /api/v1/captain/pins', 'PUT /api/v1/captain/pins/0123456789abcdef0123456789abcdef', 'DELETE /api/v1/captain/pins/0123456789abcdef0123456789abcdef'] as $expected) {
            self::assertContains($expected, $checked);
        }
        foreach ($checked as $route) {
            self::assertDoesNotMatchRegularExpression('#^\S+ /api/v1/(economy/|captain/berth)#', $route, 'The island economy routes were removed (RemovedIslandRoutesTest).');
        }
    }
}
