<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\FleetBank;
use App\Entity\User;
use App\Tests\Factory;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\Mime\Email;

abstract class WebCase extends WebTestCase
{
    protected KernelBrowser $client;

    protected function setUp(): void
    {
        $this->client = static::createClient();
    }

    protected function user(string $name, bool $admin = false, bool $verified = true): User
    {
        return Factory::user(static::getContainer(), $name, $admin, $verified);
    }

    /**
     * @param array<string, mixed>  $body
     * @param array<string, string> $server
     */
    protected function postJson(string $uri, array $body, array $server = []): void
    {
        $this->client->request('POST', $uri, server: ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', ...$server], content: json_encode($body, \JSON_THROW_ON_ERROR));
    }

    /**
     * @param array<string, mixed>  $body
     * @param array<string, string> $server
     */
    protected function sendJson(string $method, string $uri, array $body, array $server = []): void
    {
        $this->client->request($method, $uri, server: ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', ...$server], content: json_encode($body, \JSON_THROW_ON_ERROR));
    }

    /** Seed a fresh fleet with a matching test grant, purse transfer and bank statement. */
    protected function depositFixture(User $user, int $admiral, int $amount = 600000): void
    {
        $store = static::getContainer()->get(CaptainStore::class);
        $bank = static::getContainer()->get(FleetBank::class);
        $id = (int) $user->getId();
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $bank->lock($id);
        foreach (['create' => $amount, 'deposit' => -$amount] as $command => $delta) {
            $key = CommandKey::of('fixture-bank-'.$command, $command, []);
            $receipt = $store->insertReceipt($admiral, $key, $command, ['amountMinor' => $amount], 0, $now);
            $this->db()->insert('ledger_entry', [
                'captain_id' => $admiral, 'receipt_id' => $receipt, 'account' => 'purse', 'asset' => 'silver',
                'delta' => $delta, 'balance_after' => max(0, $delta), 'counterparty' => $delta > 0 ? 'grant:start' : 'bank',
                'occurred_at' => $now->format('Y-m-d H:i:s'),
            ]);
            if ('deposit' === $command) {
                $bank->post($id, $receipt, $amount, 'purse');
            }
        }
    }

    protected function fundBank(User $user, int $amount = 600000): void
    {
        $this->db()->executeStatement('INSERT INTO fleet_bank (user_id, balance_minor) VALUES (?, ?) ON DUPLICATE KEY UPDATE balance_minor = ?', [$user->getId(), $amount, $amount]);
    }

    /** Move a live test ship clear of the Venice patrols before testing a voyage. */
    protected function moveToIonian(int $actorId): void
    {
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', 219300, '$.start.z', -55660, '$.legs', JSON_ARRAY()) WHERE id = ?", [$actorId]);
        $this->db()->update('movement_voyage', ['last_challenge_ms' => null], ['actor_id' => $actorId]);
    }

    protected function db(): \Doctrine\DBAL\Connection
    {
        /** @var \Doctrine\DBAL\Connection */
        return static::getContainer()->get('doctrine.dbal.default_connection');
    }

    /**
     * @return array<string, mixed>
     *
     * @phpstan-impure
     */
    protected function json(): array
    {
        $data = json_decode((string) $this->client->getResponse()->getContent(), true, 512, \JSON_THROW_ON_ERROR);
        self::assertIsArray($data);

        return $data;
    }

    protected function errorCode(): ?string
    {
        $error = $this->json()['error'] ?? null;

        return \is_array($error) && \is_string($error['code'] ?? null) ? $error['code'] : null;
    }

    /** Link from the last email sent in the previous request. */
    protected function linkFromLastEmail(): string
    {
        $email = self::getMailerMessage();
        self::assertInstanceOf(Email::class, $email);
        $html = (string) $email->getHtmlBody();
        self::assertSame(1, preg_match('#href="(http[^"]+)"#', $html, $m), 'No link in the email');

        return html_entity_decode($m[1] ?? '');
    }

    /**
     * The exact total of an order at this quay now, priced the way the server will price it:
     * merchant calls keep moving a line, so tests quote it instead of assuming the default stock.
     */
    protected function quoteNow(string $port, string $good, int $units, bool $buy = true): int
    {
        $world = static::getContainer()->get(\App\World\WorldMap::class);
        $rank = ($world->settlement($port) ?? throw new \LogicException($port))['rank'];
        $listing = static::getContainer()->get(\App\Market\PortMarket::class)->listings($port, $rank)[$good];

        return static::getContainer()->get(\App\Market\MarketRules::class)->quote($listing['line'], $listing['stock'], $buy, $units) ?? throw new \LogicException('Cannot fill.');
    }

    /** "290.70 silver": the game's currency format for an amount in soldi. */
    protected function silver(int $minor): string
    {
        return static::getContainer()->get(\App\Captain\CaptainCatalog::class)->economy()->currency->format($minor);
    }

    /** @return list<string> */
    protected function auditTypes(): array
    {
        /** @var \Doctrine\DBAL\Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');

        return array_map('strval', $db->fetchFirstColumn('SELECT type FROM audit_event ORDER BY id'));
    }
}
