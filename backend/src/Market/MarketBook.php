<?php

declare(strict_types=1);

namespace App\Market;

use App\Movement\Pose;
use App\World\SharedData;
use App\World\WorldMap;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\RequestStack;

/**
 * @phpstan-import-type PublicQuote from MarketRules
 * @phpstan-import-type Listing from MarketLeads
 *
 * @phpstan-type Entry array{observedAt:int,source:string,sourceRef?:?string,snapshot:array<string,array{quote:PublicQuote,listing:Listing}>}
 */
final class MarketBook
{
    public const SESSION = 'market_book';

    private readonly int $retentionMs;
    private readonly int $spacingMetres;
    private readonly int $neighbourRank;
    private readonly int $urgentPercent;

    public function __construct(
        private readonly Connection $db,
        private readonly PortMarket $market,
        private readonly MarketRules $rules,
        private readonly WorldMap $world,
        private readonly RequestStack $requests,
        private readonly ClockInterface $clock,
        string $sharedDataDir,
    ) {
        $config = SharedData::json($sharedDataDir.'/economy/market-book.json');
        $this->retentionMs = 86_400_000 * (int) $config['stockChangeRetentionDays'];
        $this->urgentPercent = SharedData::json($sharedDataDir.'/economy/rumours.json')['food']['urgentPercent'];
        $this->spacingMetres = 1000 * (int) $config['seedSpacingKm'];
        $this->neighbourRank = (int) $config['seedNeighbourRank'];
    }

    /** One indexed batch per cron run. */
    public function pruneStockChanges(\DateTimeImmutable $now): int
    {
        return (int) $this->db->executeStatement(
            'DELETE FROM market_stock_change WHERE changed_ms < ? ORDER BY changed_ms LIMIT 5000',
            [(int) $now->format('Uv') - $this->retentionMs],
        );
    }

    /**
     * Home, the nearest three large ports well apart, and the town next door for a first cargo
     * within the hour (startingPorts() in soloBook.ts).
     *
     * @return list<string>
     */
    public function seeds(string $home): array
    {
        $ports = array_column($this->world->region()['settlements'], null, 'id');
        $distance = static fn (string $a, string $b): float => hypot($ports[$a]['pos']['x'] - $ports[$b]['pos']['x'], $ports[$a]['pos']['z'] - $ports[$b]['pos']['z']);
        $near = [];
        foreach ($ports as $id => $town) {
            if ($id !== $home && $town['rank'] <= $this->neighbourRank) {
                $near[$id] = $distance($home, $id);
            }
        }
        asort($near);
        $picked = [$home];
        foreach (array_keys($near) as $id) {
            if ($ports[$id]['rank'] > 2) {
                continue;
            }
            foreach ($picked as $other) {
                if ($distance($id, $other) < $this->spacingMetres) {
                    continue 2;
                }
            }
            $picked[] = $id;
            if (4 === \count($picked)) {
                break;
            }
        }

        return array_values(array_unique([...$picked, (string) array_key_first($near)]));
    }

    public function arrival(int $account, Pose $pose, int $at): void
    {
        $nearest = 475;
        $port = null;
        foreach ($this->world->region()['settlements'] as $town) {
            $distance = hypot($town['quay']['x'] - $pose->x, $town['quay']['z'] - $pose->z);
            if ($distance < $nearest) {
                $port = $town['id'];
                $nearest = $distance;
            }
        }
        if (null !== $port) {
            $this->observe($account, $port, $at, historical: true);
        }
    }

    public function observe(?int $account, string $port, int $at, string $source = 'docked', bool $historical = false, ?string $ref = null): int
    {
        $town = $this->world->settlement($port) ?? throw new \LogicException('Unknown port');
        // Both long weather holds and late offline arrivals can outlive the stock journal.
        if ($historical && $at < (int) $this->clock->now()->format('Uv') - $this->retentionMs) {
            return 0;
        }
        if (null === $account) {
            $session = $this->requests->getSession();
            $book = $session->get(self::SESSION, []);
            if (($book[$port]['observedAt'] ?? -1) < $at) {
                $bookBefore = $book[$port] ?? null;
                $book[$port] = ['observedAt' => $at, 'source' => $source, 'sourceRef' => $ref];
                $session->set(self::SESSION, $book);

                return isset($bookBefore) ? 2 : 1;
            }

            return 0;
        }

        $snapshot = [];
        foreach ($this->market->listings($port, $town['rank'], $at, $historical) as $good => $item) {
            $snapshot[$good] = ['quote' => $this->rules->publicQuote($item['line'], $item['stock']), 'listing' => ['line' => $item['line'], 'stock' => $item['stock']]];
        }

        return $this->write($account, $port, $at, $source, $ref, $snapshot);
    }

    /** @param array<string,array{quote:PublicQuote,listing:Listing}> $snapshot */
    public function write(int $account, string $port, int $at, string $source, ?string $ref, array $snapshot): int
    {
        // MariaDB evaluates assignments left to right. Compare against the old timestamp throughout.
        $update = 'seeded' === $source ? 'port_id=port_id' : '
            snapshot=IF(VALUES(observed_at)>observed_at,VALUES(snapshot),snapshot),
            source=IF(VALUES(observed_at)>observed_at,VALUES(source),source),
            source_ref=IF(VALUES(observed_at)>observed_at,VALUES(source_ref),source_ref),
            observed_at=GREATEST(observed_at,VALUES(observed_at))';

        return (int) $this->db->executeStatement('INSERT INTO market_book_entry (account_id,port_id,observed_at,source,source_ref,snapshot)
            VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE '.$update, [$account, $port, $at, $source, $ref, json_encode($snapshot, \JSON_THROW_ON_ERROR)]);
    }

    /** @return array<string,Entry> */
    public function entries(?int $account, ?string $port = null): array
    {
        if (null === $account) {
            /** @var array<string,Entry> $guest */
            $guest = $this->requests->getSession()->get(self::SESSION, []);

            // Discard any persistent-market snapshots left by an older guest session.
            $selected = null === $port ? $guest : array_intersect_key($guest, [$port => true]);

            return array_map(static fn (array $entry) => [...$entry, 'snapshot' => []], $selected);
        }
        $entries = [];
        foreach ($this->db->iterateAssociative('SELECT port_id, observed_at, source, source_ref, snapshot FROM market_book_entry WHERE account_id=?'.(null === $port ? '' : ' AND port_id=?'), null === $port ? [$account] : [$account, $port]) as $row) {
            $entries[(string) $row['port_id']] = ['observedAt' => (int) $row['observed_at'], 'source' => (string) $row['source'], 'sourceRef' => $row['source_ref'], 'snapshot' => json_decode((string) $row['snapshot'], true, 16, \JSON_THROW_ON_ERROR)];
        }

        /** @var array<string,Entry> */
        return $entries;
    }

    /** @return array<string,mixed> */
    public function publicEntries(?int $account, ?string $port): array
    {
        $out = [];
        foreach ($this->entries($account, $port) as $id => $entry) {
            $out[$id] = ['observedAt' => $entry['observedAt'], 'source' => $entry['source'], 'sourceRef' => $entry['sourceRef'] ?? null, 'goods' => array_map(static fn (array $item) => $item['quote'], $entry['snapshot'])];
            if (null === $account) {
                $out[$id]['goods'] = (object) [];

                continue;
            }
            // Classify only the frozen observation. Never ask the current market about a remote town.
            $food = array_intersect_key($entry['snapshot'], array_flip(FoodStores::IDS));
            foreach ($food as $item) {
                $stall = $item['listing'];
                if ('Famished' !== ($item['quote']['cause'] ?? null) || 100 * $stall['stock'] >= $this->urgentPercent * $stall['line']['target']) {
                    continue 2;
                }
            }
            if ($food) {
                $out[$id]['severeFood'] = true;
            }
        }

        return $out;
    }
}
