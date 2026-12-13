<?php

declare(strict_types=1);

namespace App\Tests\Functional;

final class WeatherApiTest extends WebCase
{
    public function testASignedInPlayerReadsTheLabRegionWeather(): void
    {
        $this->client->loginUser($this->user('Weather Watcher'));
        $this->client->request('GET', '/api/v1/weather/region?scene=sea:lab-region&x=10&z=-1470', server: ['HTTP_ACCEPT' => 'application/json']);

        self::assertResponseIsSuccessful();
        $body = $this->json();
        self::assertIsInt($body['serverTimeMs']);
        self::assertIsArray($body['weather']);
        self::assertSame('med-38n-18e', $body['weather']['regionId']);
        self::assertSame('Europe/Athens', $body['weather']['timeZone']);
        self::assertSame(0, $body['weather']['revision'], 'No refresh has run: the fallback preset.');
        self::assertSame('breeze', $body['weather']['seaState']);
        self::assertArrayHasKey('attribution', $body['weather']);
        self::assertNull($body['weather']['attribution'], 'The fallback preset carries no third-party data to credit.');
        self::assertIsInt($body['weather']['sunriseMs']);
    }

    public function testAnonymousRequestsAreRefused(): void
    {
        $this->client->request('GET', '/api/v1/weather/region?scene=sea:lab-region&x=0&z=0', server: ['HTTP_ACCEPT' => 'application/json']);

        self::assertResponseStatusCodeSame(401);
    }

    public function testBadQueriesAreRefused(): void
    {
        $this->client->loginUser($this->user('Weather Watcher'));

        $this->client->request('GET', '/api/v1/weather/region?scene=sea:lab-region&x=abc&z=0');
        self::assertResponseStatusCodeSame(400);
        self::assertSame('invalid_query', $this->errorCode());

        $this->client->request('GET', '/api/v1/weather/region?scene=sea:atlantis&x=0&z=0');
        self::assertResponseStatusCodeSame(404);
        self::assertSame('unknown_scene', $this->errorCode());
    }
}
