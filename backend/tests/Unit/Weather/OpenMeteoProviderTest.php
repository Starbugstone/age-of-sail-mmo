<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use App\Weather\OpenMeteoProvider;
use App\Weather\SpeedUnit;
use App\Weather\WeatherProviderException;
use App\Weather\WeatherRegion;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

/** No network: every exchange is a MockResponse. */
final class OpenMeteoProviderTest extends TestCase
{
    private const URL = 'https://api.open-meteo.com/v1/forecast';

    public function testBatchesCoordinatesInOneRequestAndParsesEachLocation(): void
    {
        $requested = null;
        $client = new MockHttpClient(static function (string $method, string $url, array $options) use (&$requested): MockResponse {
            $requested = [$method, $url, $options];

            return new MockResponse(json_encode([
                self::location(38.625, 19.25, 1797163200, ['wind_speed_10m' => 9.26, 'wind_direction_10m' => 240, 'wind_gusts_10m' => 13.9, 'cloud_cover' => 40, 'precipitation' => 0.2]),
                self::location(37.9, 23.6, 1797163200, ['wind_speed_10m' => 0.0, 'wind_direction_10m' => null, 'wind_gusts_10m' => null, 'cloud_cover' => 140, 'precipitation' => null]),
            ], \JSON_THROW_ON_ERROR));
        });

        $out = self::provider($client)->fetch(self::regions());

        self::assertNotNull($requested);
        [$method, $url, $options] = $requested;
        self::assertSame('GET', $method);
        parse_str((string) parse_url($url, \PHP_URL_QUERY), $query);
        self::assertSame('38.6000,37.9400', $query['latitude']);
        self::assertSame('19.3000,23.6400', $query['longitude']);
        self::assertSame(OpenMeteoProvider::CURRENT, $query['current']);
        self::assertSame('ms', $query['wind_speed_unit']);
        self::assertSame('unixtime', $query['timeformat']);
        self::assertArrayNotHasKey('apikey', $query, 'The free endpoint takes no key.');
        self::assertSame(5.0, $options['timeout']);
        self::assertSame(12.0, $options['max_duration']);

        self::assertSame(['med-38n-18e', 'port-piraeus'], array_keys($out));
        $ionian = $out['med-38n-18e'];
        self::assertSame(1797163200000, $ionian->observedAtMs);
        self::assertSame(240.0, $ionian->windFromDeg);
        self::assertSame(9.26, $ionian->windSpeed);
        self::assertSame(13.9, $ionian->gustSpeed);
        self::assertSame(SpeedUnit::MetresPerSecond, $ionian->speedUnit);
        self::assertSame(0.4, $ionian->cloudCover);
        self::assertSame(0.2, $ionian->precipitationMm);
        self::assertNull($out['port-piraeus']->windFromDeg, 'A calm without a bearing is passed on for the domain check.');
        self::assertNull($out['port-piraeus']->cloudCover, 'Cloud cover above 100 % is dropped.');
    }

    public function testASingleLocationAnswerIsAnObjectAndTheKeyIsSent(): void
    {
        $client = new MockHttpClient(static function (string $method, string $url): MockResponse {
            parse_str((string) parse_url($url, \PHP_URL_QUERY), $query);
            self::assertSame('secret', $query['apikey']);

            return new MockResponse(json_encode(self::location(38.6, 19.3, 1797163200, ['wind_speed_10m' => 30.0, 'wind_direction_10m' => 10], 'km/h'), \JSON_THROW_ON_ERROR));
        });

        $out = self::provider($client, 'secret')->fetch([self::regions()[0]]);

        self::assertSame(SpeedUnit::KilometresPerHour, $out['med-38n-18e']->speedUnit);
    }

    public function testALocationWithoutTimeOrUnitIsLeftOut(): void
    {
        $noTime = self::location(38.6, 19.3, 0, ['wind_speed_10m' => 3.0, 'wind_direction_10m' => 10]);
        unset($noTime['current']['time']);
        $badUnit = self::location(37.94, 23.64, 1797163200, ['wind_speed_10m' => 3.0, 'wind_direction_10m' => 10], 'furlongs/fortnight');

        $out = self::provider(new MockHttpClient(new MockResponse(json_encode([$noTime, $badUnit], \JSON_THROW_ON_ERROR))))->fetch(self::regions());

        self::assertSame([], $out);
    }

    /** @return iterable<string, array{MockResponse, string}> */
    public static function failures(): iterable
    {
        yield 'rate limited' => [new MockResponse('{"error":true,"reason":"Daily API request limit exceeded"}', ['http_code' => 429]), 'answered 429: Daily API request limit exceeded'];
        yield 'server error with HTML' => [new MockResponse('<html>oops</html>', ['http_code' => 502]), 'not JSON'];
        yield 'timeout' => [new MockResponse('', ['error' => 'Idle timeout reached']), 'did not answer'];
        yield 'too few locations' => [new MockResponse(json_encode([self::location(38.6, 19.3, 1797163200, [])], \JSON_THROW_ON_ERROR)), 'returned 1 locations for 2'];
        yield 'locations out of order' => [new MockResponse(json_encode([self::location(37.94, 23.64, 1, []), self::location(38.6, 19.3, 1, [])], \JSON_THROW_ON_ERROR)), 'does not match med-38n-18e'];
        yield 'not a list' => [new MockResponse('"hello"'), 'answered 200'];
    }

    #[DataProvider('failures')]
    public function testAFailedBatchThrows(MockResponse $response, string $message): void
    {
        $this->expectException(WeatherProviderException::class);
        $this->expectExceptionMessage($message);
        self::provider(new MockHttpClient($response))->fetch(self::regions());
    }

    public function testAnEmptyBatchMakesNoRequest(): void
    {
        $client = new MockHttpClient([]);
        self::assertSame([], self::provider($client)->fetch([]));
        self::assertSame(0, $client->getRequestsCount());
    }

    private static function provider(MockHttpClient $client, string $key = ''): OpenMeteoProvider
    {
        return new OpenMeteoProvider($client, self::URL, $key, 5.0, 12.0);
    }

    /** @return list<WeatherRegion> */
    private static function regions(): array
    {
        return [
            new WeatherRegion('med-38n-18e', 'cell', 38.6, 19.3, 'Europe/Athens'),
            new WeatherRegion('port-piraeus', 'port', 37.94, 23.64, 'Europe/Athens'),
        ];
    }

    /**
     * @param array<string, float|int|null> $current
     *
     * @return array<string, mixed>
     */
    private static function location(float $lat, float $lon, int $time, array $current, string $unit = 'm/s'): array
    {
        return [
            'latitude' => $lat,
            'longitude' => $lon,
            'utc_offset_seconds' => 0,
            'current_units' => ['time' => 'unixtime', 'interval' => 'seconds', 'wind_speed_10m' => $unit, 'wind_direction_10m' => '°', 'wind_gusts_10m' => $unit, 'cloud_cover' => '%', 'precipitation' => 'mm'],
            'current' => ['time' => $time, 'interval' => 900, ...$current],
        ];
    }
}
