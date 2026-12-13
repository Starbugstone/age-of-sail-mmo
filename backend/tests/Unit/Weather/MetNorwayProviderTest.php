<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use App\Weather\CachedForecast;
use App\Weather\MetNorwayProvider;
use App\Weather\SpeedUnit;
use App\Weather\WeatherFetchIncomplete;
use App\Weather\WeatherRegion;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Log\AbstractLogger;
use Symfony\Component\Clock\MockClock;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

/** No network: every exchange is a MockResponse. */
final class MetNorwayProviderTest extends TestCase
{
    private const URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
    private const AGENT = 'Maestrale/test https://example.invalid/';
    /** 12:10 UTC: with the 30-minute lead the 12:00 step is "now". */
    private const NOW = '2026-12-13 12:10:00 UTC';
    private const EXPIRES = 'Sun, 13 Dec 2026 12:40:00 GMT';

    private MockClock $clock;
    private InMemoryForecastCache $cache;
    /** @var list<array{string, string}> */
    private array $logs = [];

    protected function setUp(): void
    {
        $this->clock = new MockClock(self::NOW);
        $this->cache = new InMemoryForecastCache();
        $this->logs = [];
    }

    public function testParsesACompactForecastAndSendsAnIdentifiedRequest(): void
    {
        $requests = [];
        $client = new MockHttpClient(static function (string $method, string $url, array $options) use (&$requests): MockResponse {
            $requests[] = [$method, $url, $options];

            return MetNorwayFixture::response($url, self::EXPIRES);
        });

        $out = $this->provider($client)->fetch([self::ionian()]);

        self::assertCount(1, $requests);
        [$method, $url, $options] = $requests[0];
        self::assertSame('GET', $method);
        self::assertStringStartsWith(self::URL.'?', $url);
        parse_str((string) parse_url($url, \PHP_URL_QUERY), $query);
        self::assertSame(['lat' => '38.6', 'lon' => '19.3', 'altitude' => '0'], $query);
        self::assertSame(['User-Agent: '.self::AGENT], $options['normalized_headers']['user-agent']);
        self::assertSame(['Accept: application/json'], $options['normalized_headers']['accept']);
        self::assertArrayNotHasKey('if-modified-since', $options['normalized_headers'], 'Nothing is cached yet.');
        self::assertSame(5.0, $options['timeout']);
        self::assertSame(12.0, $options['max_duration']);
        self::assertSame(3, $options['max_redirects']);

        $o = $out['med-38n-18e'];
        self::assertSame((new \DateTimeImmutable('2026-12-13 12:00:00 UTC'))->getTimestamp() * 1000, $o->observedAtMs, 'observedAt is the step time.');
        self::assertSame(240.0, $o->windFromDeg);
        self::assertSame(9.26, $o->windSpeed);
        self::assertSame(SpeedUnit::MetresPerSecond, $o->speedUnit);
        self::assertNull($o->gustSpeed, 'The 12:00 step has no gust.');
        self::assertSame(0.625, $o->cloudCover);
        self::assertSame(1.2, $o->precipitationMm, 'Without next_1_hours the 6-hour amount is used.');

        $cached = $this->cache->entries['met-norway']['38.6,19.3'];
        self::assertSame(MetNorwayFixture::LAST_MODIFIED, $cached->lastModified);
        self::assertSame((new \DateTimeImmutable('2026-12-13 12:40:00 UTC'))->getTimestamp() * 1000, $cached->expiresAtMs);
        self::assertSame($this->nowMs(), $cached->fetchedAtMs);
    }

    /** @return iterable<string, array{string, string|null}> */
    public static function steps(): iterable
    {
        yield 'just after a step' => ['2026-12-13 12:00:00 UTC', '2026-12-13T12:00:00Z'];
        yield 'before half past, the step behind' => ['2026-12-13 12:29:00 UTC', '2026-12-13T12:00:00Z'];
        yield 'after half past, the step ahead' => ['2026-12-13 12:31:00 UTC', '2026-12-13T13:00:00Z'];
        yield 'between 6-hour steps, the last one' => ['2026-12-14 21:00:00 UTC', '2026-12-14T18:00:00Z'];
        yield 'before the first step' => ['2026-12-13 09:00:00 UTC', null];
    }

    #[DataProvider('steps')]
    public function testPicksTheLatestStepAtOrBeforeNowPlusTheLead(string $now, ?string $expected): void
    {
        $limitMs = (new \DateTimeImmutable($now))->getTimestamp() * 1000 + 1_800_000;

        $o = MetNorwayProvider::observation(MetNorwayFixture::document(), $limitMs);

        self::assertSame(null === $expected ? null : (new \DateTimeImmutable($expected))->getTimestamp() * 1000, $o?->observedAtMs);
    }

    public function testReadsGustAndHourlyPrecipitationWhenPresent(): void
    {
        $o = MetNorwayProvider::observation(MetNorwayFixture::document(), (new \DateTimeImmutable('2026-12-13 11:00:00 UTC'))->getTimestamp() * 1000);

        self::assertNotNull($o);
        self::assertSame([305.0, 6.8, 11.2, 0.45, 0.1], [$o->windFromDeg, $o->windSpeed, $o->gustSpeed, $o->cloudCover, $o->precipitationMm]);
    }

    public function testMissingGustAndPrecipitationAreNull(): void
    {
        $o = MetNorwayProvider::observation(MetNorwayFixture::document(), (new \DateTimeImmutable('2026-12-15 00:00:00 UTC'))->getTimestamp() * 1000);

        self::assertNotNull($o);
        self::assertSame([190.0, 3.2], [$o->windFromDeg, $o->windSpeed]);
        self::assertNull($o->gustSpeed);
        self::assertNull($o->precipitationMm, 'No next_1_hours and no next_6_hours.');
    }

    public function testAnUnknownSpeedUnitGivesNoObservation(): void
    {
        $doc = MetNorwayFixture::document();
        $doc['properties']['meta']['units']['wind_speed'] = 'furlongs/fortnight';

        self::assertNull(MetNorwayProvider::observation($doc, PHP_INT_MAX));
    }

    /** @return iterable<string, array{float, string}> */
    public static function coordinates(): iterable
    {
        yield 'short' => [38.6, '38.6'];
        yield 'four decimals' => [37.9425, '37.9425'];
        yield 'truncated, not rounded' => [38.123456, '38.1234'];
        yield 'nines stay below' => [19.99999, '19.9999'];
        yield 'negative truncates toward zero' => [-5.35678, '-5.3567'];
        yield 'tiny negative' => [-0.00001, '0'];
        yield 'integer' => [20.0, '20'];
    }

    #[DataProvider('coordinates')]
    public function testCoordinatesAreTruncatedToFourDecimals(float $degrees, string $expected): void
    {
        self::assertSame($expected, MetNorwayProvider::coordinate($degrees));
    }

    public function testTheRequestCarriesTruncatedCoordinates(): void
    {
        $client = new MockHttpClient(static function (string $method, string $url): MockResponse {
            parse_str((string) parse_url($url, \PHP_URL_QUERY), $query);
            self::assertSame(['lat' => '38.1234', 'lon' => '-5.3567', 'altitude' => '0'], $query);

            return MetNorwayFixture::response($url, self::EXPIRES);
        });

        $out = $this->provider($client)->fetch([new WeatherRegion('port-test', 'port', 38.123456, -5.35678, 'Europe/Madrid')]);

        self::assertArrayHasKey('port-test', $out);
        self::assertSame(1, $client->getRequestsCount());
    }

    /** @return iterable<string, array{string}> */
    public static function blankAgents(): iterable
    {
        yield 'empty' => [''];
        yield 'spaces' => ['   '];
    }

    #[DataProvider('blankAgents')]
    public function testRefusesWithoutAUserAgentAndSendsNothing(string $agent): void
    {
        $client = new MockHttpClient([]);

        try {
            $this->provider($client, agent: $agent)->fetch([self::ionian()]);
            self::fail('The provider should refuse.');
        } catch (WeatherFetchIncomplete $e) {
            self::assertTrue($e->stopRefresh);
            self::assertSame([], $e->observations);
            self::assertStringContainsString("set WEATHER_MET_NO_USER_AGENT to 'Maestrale/<version> <contact URL or email>'", $e->getMessage());
        }
        self::assertSame(0, $client->getRequestsCount());
    }

    public function testNoSecondRequestBeforeExpiresThenRevalidatesWithTheExactLastModified(): void
    {
        $seen = [];
        $client = new MockHttpClient(static function (string $method, string $url, array $options) use (&$seen): MockResponse {
            $seen[] = $options['normalized_headers']['if-modified-since'] ?? null;

            return 1 === \count($seen)
                ? MetNorwayFixture::response($url, self::EXPIRES)
                : new MockResponse('', ['http_code' => 304, 'response_headers' => ['Expires' => 'Sun, 13 Dec 2026 13:45:00 GMT']]);
        });
        $provider = $this->provider($client);

        $provider->fetch([self::ionian()]);
        $this->clock->modify('+29 minutes');
        $beforeExpiry = $provider->fetch([self::ionian()]);
        self::assertSame(1, $client->getRequestsCount(), 'Expires has not passed: the cache answers.');
        self::assertSame((new \DateTimeImmutable('2026-12-13 13:00:00 UTC'))->getTimestamp() * 1000, $beforeExpiry['med-38n-18e']->observedAtMs, 'At 12:39 the 13:00 step is the nearest.');

        $this->clock->modify('+2 minutes');
        $revalidated = $provider->fetch([self::ionian()]);

        self::assertSame(2, $client->getRequestsCount());
        self::assertSame([null, ['If-Modified-Since: '.MetNorwayFixture::LAST_MODIFIED]], $seen);
        self::assertSame(9.8, $revalidated['med-38n-18e']->windSpeed, 'The 304 reuses the cached body.');
        $cached = $this->cache->entries['met-norway']['38.6,19.3'];
        self::assertSame(MetNorwayFixture::LAST_MODIFIED, $cached->lastModified, 'The Last-Modified stays the one received with the body.');
        self::assertSame((new \DateTimeImmutable('2026-12-13 13:45:00 UTC'))->getTimestamp() * 1000, $cached->expiresAtMs, 'The 304 renews Expires.');
        self::assertSame($this->nowMs(), $cached->fetchedAtMs);
    }

    public function testTheMinimumRefetchIntervalOutlastsAShortExpires(): void
    {
        $client = new MockHttpClient(static fn (string $method, string $url): MockResponse => MetNorwayFixture::response($url, self::EXPIRES));
        $provider = $this->provider($client, minRefetchMs: 3 * 3_600_000);

        $provider->fetch([self::ionian()]);
        $this->clock->modify('+2 hours 59 minutes');
        $this->fetchIgnoringStaleSteps($provider);
        self::assertSame(1, $client->getRequestsCount(), 'Expires passed long ago, but three hours have not.');
        $this->clock->modify('+1 minute');
        $this->fetchIgnoringStaleSteps($provider);
        self::assertSame(2, $client->getRequestsCount());
    }

    public function testTheSpreadGivesEachPointAFixedIntervalBetweenTheMinimumAndTwiceIt(): void
    {
        $provider = $this->provider(new MockHttpClient([]), minRefetchMs: 3 * 3_600_000, spreadMs: 3 * 3_600_000);
        $next = static fn (string $key): int => $provider->nextRequestAtMs(new CachedForecast($key, '{}', 0, null, 0));

        $intervals = array_map($next, ['38.6,19.3', '37.94,23.64', '36.14,-5.35', '40.6,14.2']);

        foreach ($intervals as $ms) {
            self::assertGreaterThanOrEqual(3 * 3_600_000, $ms);
            self::assertLessThan(6 * 3_600_000, $ms);
        }
        self::assertGreaterThan(1, \count(array_unique($intervals)), 'Points are spread, not refetched together.');
        self::assertSame($intervals[0], $next('38.6,19.3'), 'The share is stable for a point.');
        self::assertSame(9_000_000_000, $provider->nextRequestAtMs(new CachedForecast('38.6,19.3', '{}', 9_000_000_000, null, 0)), 'A later Expires wins.');
    }

    public function testAThrottledAnswerStopsTheRefreshAndKeepsWhatWasFetched(): void
    {
        $client = new MockHttpClient(static function (string $method, string $url) use (&$client): MockResponse {
            \assert($client instanceof MockHttpClient);

            // The first wave succeeds, the second is throttled.
            return $client->getRequestsCount() < 2
                ? MetNorwayFixture::response($url, self::EXPIRES)
                : new MockResponse('', ['http_code' => 429]);
        });
        $regions = self::regions(6);

        $e = $this->expectIncomplete(fn () => $this->provider($client, concurrency: 2)->fetch($regions));

        self::assertTrue($e->stopRefresh);
        self::assertSame(4, $client->getRequestsCount(), 'The second wave was already in flight; no third wave starts.');
        self::assertSame(['r0', 'r1'], array_keys($e->observations));
        self::assertStringContainsString('429', $e->problems[0]);
        self::assertCount(1, array_filter($e->problems, static fn (string $p): bool => str_contains($p, '429')), 'One throttle message, not one per answer.');
        self::assertStringContainsString('2 MET Norway location(s) not requested', $e->problems[\count($e->problems) - 1]);
    }

    public function testAForbiddenAnswerStopsTheRefreshAndLogsAConfigurationError(): void
    {
        $client = new MockHttpClient([new MockResponse('Forbidden', ['http_code' => 403])]);

        $e = $this->expectIncomplete(fn () => $this->provider($client, concurrency: 1)->fetch(self::regions(3)));

        self::assertTrue($e->stopRefresh);
        self::assertSame(1, $client->getRequestsCount());
        self::assertStringContainsString('WEATHER_MET_NO_USER_AGENT', $e->problems[0]);
        self::assertSame('error', $this->logs[0][0] ?? null);
        self::assertStringContainsString('403', $this->logs[0][1]);
    }

    /** @return iterable<string, array{MockResponse, string}> */
    public static function regionFailures(): iterable
    {
        yield 'server error' => [new MockResponse('<html>oops</html>', ['http_code' => 503]), 'answered 503'];
        yield 'timeout' => [new MockResponse('', ['error' => 'Idle timeout reached']), 'did not answer'];
        yield 'not JSON' => [new MockResponse('<html>maintenance</html>'), 'not a forecast'];
        yield 'empty timeseries' => [new MockResponse('{"type":"Feature","properties":{"timeseries":[]}}'), 'not a forecast'];
        yield 'another place' => [new MockResponse('{"geometry":{"coordinates":[10.7,59.9,0]},"properties":{"timeseries":[{"time":"2026-12-13T12:00:00Z","data":{}}]}}'), 'not a forecast'];
    }

    #[DataProvider('regionFailures')]
    public function testAFailedPointIsLeftOutAndTheOthersPublish(MockResponse $failure, string $message): void
    {
        $client = new MockHttpClient(static function (string $method, string $url) use ($failure): MockResponse {
            return str_contains($url, 'lat=38.6') ? $failure : MetNorwayFixture::response($url, self::EXPIRES);
        });

        $e = $this->expectIncomplete(fn () => $this->provider($client)->fetch([self::ionian(), self::piraeus()]));

        self::assertFalse($e->stopRefresh);
        self::assertSame(['port-piraeus'], array_keys($e->observations));
        self::assertCount(1, $e->problems);
        self::assertStringStartsWith('38.6,19.3: ', $e->problems[0]);
        self::assertStringContainsString($message, $e->problems[0]);
        self::assertArrayNotHasKey('38.6,19.3', $this->cache->entries['met-norway'], 'A failed answer is not cached.');
    }

    public function testAtMostTheConcurrencyLimitIsInFlightAndWavesAreSpaced(): void
    {
        $started = 0;
        $finished = 0;
        $maxInFlight = 0;
        $client = new MockHttpClient(static function (string $method, string $url) use (&$started, &$finished, &$maxInFlight): MockResponse {
            ++$started;
            $maxInFlight = max($maxInFlight, $started - $finished);
            $body = (static function () use ($url, &$finished): \Generator {
                yield MetNorwayFixture::bodyFor($url);
                ++$finished;
            })();

            return new MockResponse($body, ['response_headers' => ['Expires' => self::EXPIRES]]);
        });
        $startMs = $this->nowMs();

        $out = $this->provider($client, concurrency: 4, waveMs: 500)->fetch(self::regions(10));

        self::assertCount(10, $out);
        self::assertSame(10, $client->getRequestsCount());
        self::assertSame(4, $maxInFlight, 'Four requests overlap, never more.');
        self::assertSame(1000, $this->nowMs() - $startMs, 'Three waves, 500 ms apart.');
    }

    public function testNoRequestStartsAfterTheDeadline(): void
    {
        $client = new MockHttpClient(static fn (string $method, string $url): MockResponse => MetNorwayFixture::response($url, self::EXPIRES));

        $e = $this->expectIncomplete(fn () => $this->provider($client, concurrency: 4, waveMs: 1000)->fetch(self::regions(10), $this->nowMs() + 1500));

        self::assertTrue($e->stopRefresh);
        self::assertSame(8, $client->getRequestsCount(), 'Waves at 0 and 1000 ms; the one at 2000 ms is past the deadline.');
        self::assertCount(8, $e->observations);
        self::assertStringContainsString('budget spent before 2 MET Norway location(s)', $e->problems[0]);
    }

    public function testCachedPointsNeedNoRequest(): void
    {
        $this->cache->save('met-norway', new CachedForecast('38.6,19.3', MetNorwayFixture::bodyFor('?lat=38.6&lon=19.3'), $this->nowMs() + 60_000, MetNorwayFixture::LAST_MODIFIED, $this->nowMs()));
        $client = new MockHttpClient([]);

        $out = $this->provider($client)->fetch([self::ionian()]);

        self::assertSame(0, $client->getRequestsCount());
        self::assertSame(240.0, $out['med-38n-18e']->windFromDeg);
    }

    public function testAnEmptyBatchMakesNoRequest(): void
    {
        $client = new MockHttpClient([]);
        self::assertSame([], $this->provider($client)->fetch([]));
        self::assertSame(0, $client->getRequestsCount());
    }

    private function provider(MockHttpClient $client, string $agent = self::AGENT, int $concurrency = 4, int $waveMs = 0, int $minRefetchMs = 0, int $spreadMs = 0): MetNorwayProvider
    {
        $logs = &$this->logs;
        $logger = new class($logs) extends AbstractLogger {
            /** @param list<array{string, string}> $logs */
            public function __construct(private array &$logs)
            {
            }

            public function log($level, \Stringable|string $message, array $context = []): void
            {
                $this->logs[] = [(string) $level, (string) $message];
            }
        };

        return new MetNorwayProvider($client, $this->cache, $this->clock, $logger, self::URL, $agent, 5.0, 12.0, 1_800_000, $concurrency, $waveMs, $minRefetchMs, $spreadMs);
    }

    /** @param callable(): mixed $fetch */
    private function expectIncomplete(callable $fetch): WeatherFetchIncomplete
    {
        try {
            $fetch();
        } catch (WeatherFetchIncomplete $e) {
            return $e;
        }
        self::fail('The batch should be incomplete.');
    }

    /** Past the fixture's hourly steps a fetch may report stale steps; only the requests matter here. */
    private function fetchIgnoringStaleSteps(MetNorwayProvider $provider): void
    {
        try {
            $provider->fetch([self::ionian()]);
        } catch (WeatherFetchIncomplete) {
        }
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }

    private static function ionian(): WeatherRegion
    {
        return new WeatherRegion('med-38n-18e', 'cell', 38.6, 19.3, 'Europe/Athens');
    }

    private static function piraeus(): WeatherRegion
    {
        return new WeatherRegion('port-piraeus', 'port', 37.94, 23.64, 'Europe/Athens');
    }

    /** @return list<WeatherRegion> */
    private static function regions(int $count): array
    {
        return array_map(static fn (int $i): WeatherRegion => new WeatherRegion('r'.$i, 'cell', 30.0 + $i, 10.0 + $i, 'UTC'), range(0, $count - 1));
    }
}
