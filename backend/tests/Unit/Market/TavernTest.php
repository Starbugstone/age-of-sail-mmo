<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Audit\AuditLog;
use App\Market\MarketBook;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\Market\Tavern;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use App\World\WorldMap;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;
use Symfony\Component\Clock\MockClock;
use Symfony\Component\HttpFoundation\RequestStack;

final class TavernTest extends TestCase
{
    private const VENICE = 'gn-3164603';
    private const DATA = __DIR__.'/../../../../shared/data';

    private function tavern(MockClock $clock, string $scarce = 'stockBand'): Tavern
    {
        $db = $this->createStub(Connection::class);
        $db->method('iterateAssociative')->willReturnCallback(static function () use ($scarce): \Generator {
            foreach (['gn-3178784' => 'Famished', 'gn-2525473' => 'Too far away.', 'gn-3193341' => 'The harvest failed.', 'gn-3165185' => null, 'gn-3192224' => null] as $port => $cause) {
                $quote = [$scarce => 'scarce', 'cause' => $cause, 'buy' => 1357, 'sell' => 1234] + ['stockBand' => 'plenty', 'roomBand' => 'plenty'];
                yield ['port_id' => $port, 'observed_at' => 12345, 'source' => 'hail', 'source_ref' => 'Private ship', 'snapshot' => json_encode(['glass' => ['quote' => $quote]], \JSON_THROW_ON_ERROR)];
            }
        });
        $cache = new ArrayAdapter();
        $requests = new RequestStack();
        $rules = new MarketRules(self::DATA, marketEvents: false);
        $world = new WorldMap(self::DATA, $cache);
        $shipping = new Shipping(self::DATA, $cache, new MerchantFleet(self::DATA, $db));
        $audit = new AuditLog($this->createStub(EntityManagerInterface::class), $clock, $requests);
        $market = new PortMarket($db, $rules, $shipping, $clock, $audit);
        $book = new MarketBook($db, $market, $rules, $world, $requests, $clock, self::DATA);

        return new Tavern(self::DATA, $book, $world, $clock, $rules, $market);
    }

    public function testTheSameReportKeepsItsFactsAsTheSpeakersChange(): void
    {
        $clock = new MockClock('@1797163200');
        foreach (['stockBand' => '/short of|shortage of|running low on|hard to find/', 'roomBand' => '/surplus|more than enough|glut|to spare/'] as $band => $pattern) {
            $tavern = $this->tavern($clock, $band);
            $previous = [];
            for ($round = 0; $round < 4; ++$round) {
                $lines = $tavern->hear(self::VENICE, 1);
                self::assertSame($lines, $tavern->hear(self::VENICE, 1));
                self::assertNotSame($previous, $lines);
                self::assertCount(3, $lines);
                $forms = [];
                foreach (['Piran', 'Trieste', 'Pula'] as $index => $town) {
                    $line = $lines[$index];
                    self::assertStringContainsString($town, $line);
                    self::assertStringContainsString('Venetian glass', $line);
                    self::assertMatchesRegularExpression($pattern, $line);
                    self::assertDoesNotMatchRegularExpression('/Private ship|Famished|Too far away|[0-9{}]/', $line);
                    $forms[] = str_replace([$town, ' The harvest failed.'], ['', ''], $line);
                }
                self::assertCount(3, array_unique($forms));
                self::assertStringEndsWith(' The harvest failed.', $lines[0]);
                $previous = $lines;
                $clock->sleep(1800);
            }
        }
    }

    public function testForecastsOnlyUseActiveCausesOnceTheEventStarts(): void
    {
        $tavern = $this->tavern(new MockClock('@1797163200'));
        $rules = new MarketRules(self::DATA);
        $events = $rules->events();
        $event = $events->between(990000, 991000)[0];
        $port = $events->ports($event['region'])[0];
        $region = $events->regionName($event['region']);
        $kind = $events->kind($event['kind']);
        self::assertNotNull($kind);
        $cause = $kind['cause'];
        $due = implode(' ', $tavern->eventsAt($port, $event['start'] - 24, $rules));
        $active = implode(' ', $tavern->eventsAt($port, $event['start'], $rules));
        self::assertStringContainsString($region, $due);
        self::assertStringContainsString($region, $active);
        self::assertStringNotContainsString($cause, $due);
        self::assertStringContainsString($cause, $active);
        self::assertDoesNotMatchRegularExpression('/[0-9{}]/', $active.$due);
        self::assertStringNotContainsString($region, implode(' ', $tavern->eventsAt($port, $event['start'] - 25, $rules)));
        self::assertStringNotContainsString($region, implode(' ', $tavern->eventsAt($port, $event['end'], $rules)));
    }
}
