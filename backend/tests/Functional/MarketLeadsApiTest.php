<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketLeads;
use App\Market\MarketRules;
use App\World\WorldMap;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** GET /api/v1/markets/{port}/leads (docs/api.md#trade-leads, docs/economy.md#trade-leads). */
final class MarketLeadsApiTest extends WebCase
{
    use ClockSensitiveTrait;

    private const VENICE = 'gn-3164603';
    private const LEADS = '/api/v1/markets/gn-3164603/leads';
    private const BUYER = ['port', 'km', 'sell', 'roomBand', 'units', 'profitableUnits', 'cost', 'proceeds', 'profit', 'cap', 'ladder', 'observedAt', 'source', 'serverTimeMs'];

    /** @return array<string, mixed> */
    private function leads(string $uri = self::LEADS): array
    {
        $this->client->request('GET', $uri);
        self::assertResponseIsSuccessful();
        self::assertStringContainsString('no-store', (string) $this->client->getResponse()->headers->get('Cache-Control'));

        return $this->json()['leads'];
    }

    public function testAProfitableGlassRunFromVeniceIsPricedOnTheSurveyAndTheLiveQuay(): void
    {
        $clock = static::mockTime('2026-12-13 12:10:00 UTC');
        $rules = static::getContainer()->get(MarketRules::class);
        $user = $this->user('Lead Reader');
        $this->client->loginUser($user);
        $book = static::getContainer()->get(\App\Market\MarketBook::class);
        foreach (['gn-3164603', 'gn-3173962', 'gn-3192224', 'gn-745044', 'gn-3176219', 'gn-3128760'] as $port) {
            $book->observe($user->getId(), $port, 1797163200000);
        }
        $leads = $this->leads();
        $tick = $rules->tick($clock->now()->getTimestamp());
        self::assertSame(['port' => self::VENICE, 'tick' => $tick, 'surveyedAtMs' => $tick * 1_800_000, 'serverTimeMs' => 1797163800000, 'limits' => ['rangeKm' => 1500, 'evaluate' => 40, 'nearby' => 10, 'keep' => 3]], array_diff_key($leads, ['buy' => 0, 'held' => 0]));
        self::assertSame([], $leads['held'], 'No captain yet: nothing aboard.');
        $listed = array_keys($rules->lines(self::VENICE, 1, $tick));
        self::assertSame($listed, array_keys($leads['buy']), 'One entry per good listed here, even when no buyer pays.');

        $glass = $leads['buy']['glass'];
        self::assertNotEmpty($glass);
        self::assertLessThanOrEqual(4, \count($glass));
        $best = $glass[0];
        self::assertSame(self::BUYER, array_keys($best));
        self::assertLessThanOrEqual($best['profitableUnits'], $best['units']);
        self::assertContains($best['profitableUnits'], array_column($best['ladder'], 0));
        self::assertGreaterThan(0, $best['profit']);
        self::assertSame($best['proceeds'] - $best['cost'], $best['profit']);
        self::assertLessThanOrEqual($rules->grant(), $best['cost'], 'Capped like Max buy by the starting purse.');
        self::assertLessThanOrEqual(1500, $best['km']);
        self::assertNotSame(self::VENICE, $best['port']);
        self::assertSame($best['sell'], $best['ladder'][0][1], 'The first rung is the posted price of one unit.');
        self::assertContains([$best['units'], $best['proceeds']], $glass[0]['ladder']);
        // The cost is today's quay: exactly what an order for those units costs now.
        self::assertSame($this->quoteNow(self::VENICE, 'glass', $best['units']), $best['cost']);
        // The buyer's side is what its own board posts in this tick.
        $this->client->request('GET', '/api/v1/markets/'.$best['port']);
        self::assertSame($best['sell'], $this->json()['board']['quotes']['glass']['sell']);
        $world = static::getContainer()->get(WorldMap::class);
        $here = $world->settlement(self::VENICE);
        $there = $world->settlement($best['port']);
        self::assertNotNull($here);
        self::assertNotNull($there);
        self::assertSame(MarketLeads::km($here['pos']['x'], $here['pos']['z'], $there['pos']['x'], $there['pos']['z']), $best['km']);
        foreach ($leads['buy'] as $good => $buyers) {
            foreach ($buyers as $b) {
                self::assertGreaterThan(0, $b['profit'], $good.' at '.$b['port']);
            }
        }
    }

    public function testAStackAboardIsRankedAgainstWhatWasPaidForIt(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Glass Carrier');
        $this->client->loginUser($user);
        $book = static::getContainer()->get(\App\Market\MarketBook::class);
        foreach (['gn-3164603', 'gn-3173962', 'gn-3192224', 'gn-745044', 'gn-3176219', 'gn-3128760'] as $port) {
            $book->observe($user->getId(), $port, 1797163200000);
        }
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $total = $this->quoteNow(self::VENICE, 'glass', 10);
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commodity' => 'glass', 'units' => 10, 'side' => 'buy', 'maxTotal' => $total, 'epoch' => 1, 'commandId' => 'leads-glass-buy-01']);
        self::assertResponseIsSuccessful();
        self::assertSame($total, $this->json()['receipt']['total']);
        $leads = $this->leads();
        self::assertSame(['glass'], array_keys($leads['held']));
        $held = $leads['held']['glass'];
        self::assertNotEmpty($held);
        foreach ($held as $b) {
            self::assertSame(self::BUYER, array_keys($b));
            self::assertSame($b['profitableUnits'], $b['units']);
            self::assertLessThanOrEqual(10, $b['cap']);
            self::assertSame(intdiv($total * $b['units'], 10), $b['cost'], 'Its share of the recorded cost.');
            self::assertSame($b['proceeds'] - $b['cost'], $b['profit']);
            self::assertGreaterThan(0, $b['profit']);
        }
        // Buying here is now capped by the smaller purse.
        $purse = 30000 - $total;
        foreach ($leads['buy']['glass'] as $b) {
            self::assertLessThanOrEqual($purse, $b['cost']);
        }

        // A stack whose cost was never recorded ranks by proceeds, with no cost or profit.
        $this->db()->executeStatement("UPDATE captain_cargo SET cost_minor = NULL WHERE commodity_id = 'glass'");
        $unrecorded = $this->leads()['held']['glass'];
        self::assertNotEmpty($unrecorded);
        self::assertNull($unrecorded[0]['cost']);
        self::assertNull($unrecorded[0]['profit']);
    }

    public function testLeadsNeverSurveyUnknownMarketsAcrossTicks(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Blank charts'));
        for ($i = 0; $i < 2; ++$i) {
            $leads = $this->leads();
            self::assertSame([], array_filter($leads['buy']));
            /** @var DebugDataHolder $holder */
            $holder = static::getContainer()->get('doctrine.debug_data_holder');
            $sql = array_column(array_values($holder->getData())[0], 'sql');
            self::assertStringContainsString('market_book', implode("\n", $sql));
            self::assertStringNotContainsString('FROM port_stock', implode("\n", $sql));
            $clock->sleep(1800);
        }
    }

    public function testErrors(): void
    {
        $this->client->request('GET', self::LEADS);
        self::assertResponseStatusCodeSame(401);
        self::assertSame('unauthenticated', $this->errorCode());
        $this->client->loginUser($this->user('Lost Pilot'));
        $this->client->request('GET', '/api/v1/markets/gn-999999999/leads');
        self::assertResponseStatusCodeSame(404);
        self::assertSame('port_unknown', $this->errorCode());
        $this->client->request('GET', self::LEADS, server: ['HTTP_X_MAESTRALE_CAPTAIN' => '999999']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('captain_unknown', $this->errorCode());
    }
}
