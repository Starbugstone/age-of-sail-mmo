<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Weather\FixtureProvider;
use App\Weather\RefreshResult;
use App\Weather\RegionalWeather;
use App\Weather\SeaState;
use App\Weather\WeatherRefresher;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\Console\Tester\CommandTester;

final class WeatherRefreshTest extends KernelTestCase
{
    use ClockSensitiveTrait;

    private const T0 = '2026-12-13 12:00:00 UTC';
    private const T0_MS = 1797163200000;

    /** @var list<string> */
    private array $tempFiles = [];

    protected function setUp(): void
    {
        static::mockTime(self::T0);
        self::bootKernel();
    }

    protected function tearDown(): void
    {
        array_map('unlink', $this->tempFiles);
        parent::tearDown();
    }

    public function testARefreshPublishesTheNextRevisionForEveryRegionAtOnce(): void
    {
        $regionCount = \count($this->service(WeatherRegions::class)->catalogue()->regions());

        $first = $this->refresher()->refreshWith($this->fixture(), true);
        static::mockTime('+1 hour');
        $second = $this->refresher()->refreshWith($this->fixture(), true);

        self::assertSame([RefreshResult::PUBLISHED, 1, $regionCount, 0, 0], [$first->outcome, $first->revision, $first->fresh, $first->stale, $first->fallback]);
        self::assertSame(2, $second->revision);
        $perRevision = $this->db()->fetchAllKeyValue('SELECT revision, COUNT(*) FROM weather_snapshot GROUP BY revision ORDER BY revision');
        self::assertSame([1 => $regionCount, 2 => $regionCount], array_map('intval', $perRevision));
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(DISTINCT effective_at_ms) FROM weather_snapshot WHERE revision = 2'), 'All regions of a revision take effect together.');

        $piraeus = $this->weather()->snapshotAt('port-piraeus', self::T0_MS + 3_600_000);
        self::assertSame(2, $piraeus->revision);
        self::assertEqualsWithDelta(deg2rad(1.0), $piraeus->fromRad, 1e-12);
        self::assertEqualsWithDelta(33.3 / 3.6, $piraeus->speedMs, 1e-9, 'km/h from the fixture becomes m/s.');
        self::assertFalse($piraeus->stale);
        $calm = $this->weather()->snapshotAt('med-38n-20e', self::T0_MS + 3_600_000);
        self::assertNull($calm->fromRad);
        self::assertSame(SeaState::Calm, $calm->seaState);
        self::assertSame(SeaState::Storm, $this->weather()->snapshotAt('med-36n-22e', self::T0_MS + 3_600_000)->seaState);
    }

    public function testAFailedPublishLeavesNoPartialRevision(): void
    {
        $this->refresher()->refreshWith($this->fixture(), true);
        $row = ['region_id' => 'med-38n-18e', 'observed_at_ms' => self::T0_MS, 'fetched_at_ms' => self::T0_MS, 'wind_from_deg' => 10.0, 'wind_speed_ms' => 5.0, 'gust_ms' => null, 'sea_state' => 'calm', 'cloud_cover' => null, 'precipitation_mm' => null, 'source' => 'fixture', 'stale' => false];
        $refresh = ['provider' => 'fixture', 'startedAtMs' => self::T0_MS + 1, 'nextRefreshDueMs' => self::T0_MS, 'fresh' => 2, 'stale' => 0, 'fallback' => 0, 'error' => null];

        try {
            // The same region twice violates the primary key halfway through the revision.
            $this->service(WeatherStore::class)->publish($refresh, self::T0_MS + 1, [['region_id' => 'med-36n-22e'] + $row, $row, $row]);
            self::fail('The duplicate row should have been refused.');
        } catch (\Doctrine\DBAL\Exception\UniqueConstraintViolationException) {
        }

        self::assertSame(1, (int) $this->db()->fetchOne('SELECT MAX(revision) FROM weather_refresh'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM weather_snapshot WHERE revision = 2'));
    }

    public function testAFailingProviderKeepsTheLastGoodSnapshotMarkedStale(): void
    {
        $this->refresher()->refreshWith($this->fixture(), true);
        static::mockTime('+1 hour');

        $result = $this->refresher()->refreshWith($this->fixture(['fail' => true]), true);

        self::assertSame([2, 0], [$result->revision, $result->fresh]);
        self::assertSame($result->stale, \count($this->service(WeatherRegions::class)->catalogue()->regions()));
        self::assertStringContainsString('reports a failure', $result->errors[0] ?? '');
        $snapshot = $this->weather()->snapshotAt('med-38n-18e', self::T0_MS + 3_600_000);
        self::assertSame(2, $snapshot->revision);
        self::assertTrue($snapshot->stale);
        self::assertSame('fixture', $snapshot->source);
        self::assertEqualsWithDelta(deg2rad(240.0), $snapshot->fromRad, 1e-12, 'The last good wind is kept.');
        self::assertSame(self::T0_MS - 600_000, $snapshot->observedAtMs, 'The observation time is the original one.');
        self::assertStringContainsString('reports a failure', (string) $this->db()->fetchOne('SELECT error FROM weather_refresh WHERE revision = 2'));
    }

    public function testRegionsWithoutHistoryUseTheFallbackPreset(): void
    {
        $result = $this->refresher()->refreshWith($this->fixture(['fail' => true]), true);

        self::assertSame(0, $result->fresh);
        self::assertGreaterThan(0, $result->fallback);
        $snapshot = $this->weather()->snapshotAt('med-38n-18e', self::T0_MS);
        self::assertSame(['fallback', true, SeaState::Breeze], [$snapshot->source, $snapshot->stale, $snapshot->seaState]);
        self::assertEqualsWithDelta(deg2rad(315.0), $snapshot->fromRad, 1e-12);
    }

    public function testInvalidObservationsAreRefusedPerRegion(): void
    {
        $result = $this->refresher()->refreshWith($this->fixture(['regions' => [
            'med-38n-18e' => ['observedAgoSec' => 60, 'windFromDeg' => 240, 'windSpeed' => -3, 'unit' => 'kn'],
            'med-38n-20e' => ['observedAgoSec' => 60, 'windSpeed' => 12, 'unit' => 'kn'],
            'med-36n-22e' => ['observedAgoSec' => 4 * 3600, 'windFromDeg' => 240, 'windSpeed' => 12, 'unit' => 'kn'],
            'med-36n-20e' => ['observedAgoSec' => -3600, 'windFromDeg' => 240, 'windSpeed' => 12, 'unit' => 'kn'],
        ]]), true);

        self::assertSame(4, $result->fallback);
        self::assertSame(['med-38n-18e: invalid_speed', 'med-38n-20e: missing_bearing', 'med-36n-20e: in_future', 'med-36n-22e: too_old'], array_values(array_filter($result->errors, static fn (string $e): bool => str_starts_with($e, 'med-3'))));
        self::assertSame('fallback', $this->weather()->snapshotAt('med-38n-18e', self::T0_MS)->source);
        self::assertSame('fixture', $this->weather()->snapshotAt('med-34n-24e', self::T0_MS)->source);
    }

    public function testSnapshotAtReadsTheRevisionInEffectAtThatTime(): void
    {
        $before = $this->weather()->snapshotAt('med-38n-18e', self::T0_MS);
        self::assertSame([0, 'fallback', true], [$before->revision, $before->source, $before->stale], 'No history: the fallback preset.');

        $this->refresher()->refreshWith($this->fixture(), true);
        static::mockTime('+1 hour');
        $this->refresher()->refreshWith($this->fixture(['default' => ['observedAgoSec' => 300, 'windFromDeg' => 90, 'windSpeed' => 5, 'unit' => 'kn']]), true);

        self::assertSame(0, $this->weather()->snapshotAt('med-38n-18e', self::T0_MS - 1)->revision);
        $first = $this->weather()->snapshotAt('med-38n-18e', self::T0_MS + 3_599_999);
        self::assertSame([1, self::T0_MS, self::T0_MS + 1_800_000], [$first->revision, $first->effectiveAtMs, $first->nextRefreshDueMs]);
        self::assertEqualsWithDelta(deg2rad(240.0), $first->fromRad, 1e-12);
        $second = $this->weather()->snapshotAt('med-38n-18e', self::T0_MS + 3_600_000);
        self::assertSame(2, $second->revision);
        self::assertEqualsWithDelta(deg2rad(90.0), $second->fromRad, 1e-12);

        // A missed refresh: three hours later nothing new was published.
        self::assertTrue($this->weather()->snapshotAt('med-38n-18e', self::T0_MS + 4 * 3_600_000 + 1)->stale);
    }

    public function testBlendAcrossNorthAndAcrossPublications(): void
    {
        $point = static fn (int $deg): array => ['observedAgoSec' => 60, 'windFromDeg' => $deg, 'windSpeed' => 10, 'unit' => 'm/s'];
        $this->refresher()->refreshWith($this->fixture(['default' => $point(359), 'regions' => ['port-piraeus' => $point(1)]]), true);
        $x = (23.64 - 15) * 111320 * cos(deg2rad(38));
        $z = -0.06 * 111320;
        $read = fn (float $offset, int $ms): float => $this->weather()->atPosition('sea:mediterranean', $x + $offset, $z, self::T0_MS + $ms)->fromDeg() ?? 180;
        self::assertEqualsWithDelta(1, $read(0, 0), 0.0001);
        $previous = $read(-50000, 0);
        for ($i = -49000; $i <= 0; $i += 1000) {
            $angle = $read($i, 0);
            self::assertLessThan(1.01, min($angle, 360 - $angle));
            self::assertLessThan(0.65, abs(fmod($angle - $previous + 540, 360) - 180));
            $previous = $angle;
        }
        static::mockTime('+30 minutes');
        $this->refresher()->refreshWith($this->fixture(['default' => $point(359)]), true);
        self::assertEqualsWithDelta(1, $read(0, 1_800_000), 0.0001);
        $mid = $read(0, 1_950_000);
        self::assertLessThan(0.001, min($mid, 360 - $mid));
        self::assertEqualsWithDelta(359, $read(0, 2_100_000), 0.0001);
    }

    public function testSnapshotsCarryLocalSunriseAndSunset(): void
    {
        $ionian = $this->weather()->snapshotAt('med-38n-18e', self::T0_MS);
        $gibraltar = $this->weather()->snapshotAt('port-gibraltar', self::T0_MS);

        self::assertSame('Europe/Athens', $ionian->timeZone);
        self::assertSame('2026-12-13 05:51', gmdate('Y-m-d H:i', intdiv((int) $ionian->sunriseMs, 1000)));
        self::assertSame('2026-12-13 15:22', gmdate('Y-m-d H:i', intdiv((int) $ionian->sunsetMs, 1000)));
        self::assertGreaterThan($ionian->sunsetMs, $gibraltar->sunsetMs, 'The western harbour keeps daylight after the Ionian sunset.');
    }

    public function testCronRefreshesEveryHalfHourAndSkipsWhileFresh(): void
    {
        $cron = new CommandTester((new Application(self::$kernel ?? self::bootKernel()))->find('app:cron:run'));

        $cron->execute([]);
        self::assertStringContainsString('Weather: published revision 1', $cron->getDisplay());
        static::mockTime('+10 minutes');
        $cron->execute([]);
        self::assertStringContainsString('Weather: skipped, the last refresh is recent.', $cron->getDisplay());
        static::mockTime('+19 minutes');
        $cron->execute([]);
        self::assertStringContainsString('skipped', $cron->getDisplay());
        static::mockTime('+1 minute');
        $cron->execute([]);
        self::assertStringContainsString('Weather: published revision 2', $cron->getDisplay());
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM weather_refresh'));
    }

    public function testCronDeletesRevisionsPastRetentionButKeepsTheNewest(): void
    {
        $this->refresher()->refreshWith($this->fixture(), true);
        static::mockTime('+1 hour');
        $this->refresher()->refreshWith($this->fixture(), true);
        static::mockTime('+10 days');

        $cron = new CommandTester((new Application(self::$kernel ?? self::bootKernel()))->find('app:cron:run'));
        $cron->execute([]);

        self::assertSame([2, 3], array_map('intval', $this->db()->fetchFirstColumn('SELECT revision FROM weather_refresh ORDER BY revision')));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM weather_snapshot WHERE revision = 1'));
    }

    public function testTheRefreshCommandRunsWithTheConfiguredProvider(): void
    {
        $command = new CommandTester((new Application(self::$kernel ?? self::bootKernel()))->find('app:weather:refresh'));
        $command->execute([]);
        self::assertStringContainsString('published revision 1', $command->getDisplay());
        $command->execute([]);
        self::assertStringContainsString('skipped', $command->getDisplay());
        $command->execute(['--force' => true]);
        self::assertStringContainsString('published revision 2', $command->getDisplay());
    }

    /** @param array<string, mixed>|null $doc */
    private function fixture(?array $doc = null): FixtureProvider
    {
        $path = \dirname(__DIR__).'/Unit/Weather/fixtures/observations.json';
        if (null !== $doc) {
            $path = (string) tempnam(sys_get_temp_dir(), 'weather');
            file_put_contents($path, json_encode($doc + ['default' => ['observedAgoSec' => 600, 'windFromDeg' => 240, 'windSpeed' => 18, 'unit' => 'kn']], \JSON_THROW_ON_ERROR));
            $this->tempFiles[] = $path;
        }

        return new FixtureProvider($path, $this->service(ClockInterface::class));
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
