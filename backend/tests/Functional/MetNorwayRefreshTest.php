<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Tests\Unit\Weather\MetNorwayFixture;
use App\Weather\DbalForecastCache;
use App\Weather\MetNorwayProvider;
use App\Weather\RefreshResult;
use App\Weather\RegionalWeather;
use App\Weather\WeatherRefresher;
use App\Weather\WeatherRegions;
use Doctrine\DBAL\Connection;
use Psr\Log\NullLogger;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/** The scheduled refresh through MET Norway with a MockHttpClient and the real forecast cache table. */
final class MetNorwayRefreshTest extends KernelTestCase
{
    use ClockSensitiveTrait;

    private const T0 = '2026-12-13 12:10:00 UTC';
    private const STEP_12_MS = 1797163200000;
    private const EXPIRES = 'Sun, 13 Dec 2026 12:40:00 GMT';

    protected function setUp(): void
    {
        static::mockTime(self::T0);
        self::bootKernel();
    }

    public function testSixStaggeredGroupsCoverEveryRegionAndPublishEveryHalfHour(): void
    {
        $client = new MockHttpClient(static fn (string $method, string $url): MockResponse => MetNorwayFixture::response($url, self::EXPIRES));
        $provider = $this->provider($client);
        $regionCount = \count($this->service(WeatherRegions::class)->catalogue()->regions());

        static::mockTime('2026-12-13 11:55:00 UTC');
        for ($i = 0; $i < 6; ++$i) {
            $before = $client->getRequestsCount();
            $this->refresher()->refreshWith($provider);
            self::assertLessThanOrEqual(ceil($regionCount / 6), $client->getRequestsCount() - $before);
            static::mockTime('+5 minutes');
        }
        $first = $this->refresher()->refreshWith($provider, true);
        self::assertSame([RefreshResult::PUBLISHED, 3, $regionCount, 0, 0, []], [$first->outcome, $first->revision, $first->fresh, $first->stale, $first->fallback, $first->errors]);
        self::assertSame($regionCount, $client->getRequestsCount(), 'One request per region, none repeated.');
        self::assertSame($regionCount, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM weather_forecast_cache WHERE provider = 'met-norway'"));
        self::assertSame(MetNorwayFixture::LAST_MODIFIED, $this->db()->fetchOne("SELECT last_modified FROM weather_forecast_cache WHERE coord_key = '38.6,19.3'"));
        $ionian = $this->weather()->snapshotAt('med-38n-18e', self::STEP_12_MS + 3_600_000);
        self::assertSame(['met-norway', false, self::STEP_12_MS], [$ionian->source, $ionian->stale, $ionian->observedAtMs]);
        self::assertEqualsWithDelta(deg2rad(240.0), $ionian->fromRad, 1e-12);
        self::assertSame(9.26, $ionian->speedMs);
        self::assertNull($ionian->gustMs);
        self::assertSame(1.2, $ionian->precipitationMm);
        self::assertSame('Data from MET Norway', $ionian->toArray()['attribution']['text'] ?? null);

        // Half an hour later Expires has passed, but the three-hour minimum has not: no request.
        static::mockTime('+30 minutes');
        $second = $this->refresher()->refreshWith($provider, true);

        self::assertSame([$regionCount, []], [$second->fresh, $second->errors]);
        self::assertSame($regionCount, $client->getRequestsCount());
        $later = $this->weather()->snapshotAt('med-38n-18e', self::STEP_12_MS + 7_200_000);
        self::assertSame([4, self::STEP_12_MS + 3_600_000, 9.8], [$later->revision, $later->observedAtMs, $later->speedMs], 'The 13:00 step, read from the cache.');
    }

    public function testAThrottledRefreshStopsAndRegionsKeepTheirLastSnapshot(): void
    {
        $provider = $this->provider(new MockHttpClient(static fn (string $m, string $url): MockResponse => MetNorwayFixture::response($url, self::EXPIRES)));
        $provider->fetch([$this->service(WeatherRegions::class)->catalogue()->region('med-38n-18e')]);
        $this->refresher()->refreshWith($provider, true);
        static::mockTime('+7 hours');
        $throttled = new MockHttpClient(static fn (): MockResponse => new MockResponse('', ['http_code' => 429]));

        $result = $this->refresher()->refreshWith($this->provider($throttled), true);

        self::assertSame(4, $throttled->getRequestsCount(), 'One wave, then the refresh stops.');
        self::assertSame(0, $result->fresh);
        self::assertStringContainsString('429', $result->errors[0] ?? '');
        $ionian = $this->weather()->snapshotAt('med-38n-18e', self::STEP_12_MS + 8 * 3_600_000);
        self::assertSame(['met-norway', true, self::STEP_12_MS], [$ionian->source, $ionian->stale, $ionian->observedAtMs]);
        self::assertStringContainsString('429', (string) $this->db()->fetchOne('SELECT error FROM weather_refresh WHERE revision = 2'));
    }

    public function testTheConfiguredProviderIdentifiesItselfWithTheDemoSite(): void
    {
        $agents = [];
        $client = new MockHttpClient(static function (string $method, string $url, array $options) use (&$agents): MockResponse {
            $agents[] = $options['normalized_headers']['user-agent'][0] ?? null;

            return MetNorwayFixture::response($url, self::EXPIRES);
        });
        self::getContainer()->set(HttpClientInterface::class, $client);

        $provider = $this->service(MetNorwayProvider::class);
        $provider->fetch([$this->service(WeatherRegions::class)->catalogue()->regions()[0]]);

        self::assertSame(['User-Agent: Maestrale/0.1 https://maestrale.starbugstone.com/'], $agents);
    }

    private function provider(MockHttpClient $client): MetNorwayProvider
    {
        return new MetNorwayProvider(
            $client,
            $this->service(DbalForecastCache::class),
            $this->service(ClockInterface::class),
            new NullLogger(),
            'https://api.met.no/weatherapi/locationforecast/2.0/compact',
            'Maestrale/test https://example.invalid/',
            5.0,
            12.0,
            1_800_000,
            4,
            0,
            3 * 3_600_000,
            0,
        );
    }

    private function refresher(): WeatherRefresher
    {
        return $this->service(WeatherRefresher::class);
    }

    private function weather(): RegionalWeather
    {
        return $this->service(RegionalWeather::class);
    }

    private function db(): Connection
    {
        return $this->service(Connection::class);
    }

    /**
     * @template T of object
     *
     * @param class-string<T> $id
     *
     * @return T
     */
    private function service(string $id): object
    {
        $service = self::getContainer()->get($id);
        self::assertInstanceOf($id, $service);

        return $service;
    }
}
