<?php

declare(strict_types=1);

namespace App\Company;

use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Log\LogRules;
use App\Log\LogStore;
use App\Market\MarketBook;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\World\WorldMap;
use Doctrine\DBAL\Exception\RetryableException;

/**
 * Orders about officers and the payday that comes with docking (docs/ships-company.md). Lock order:
 * captain, movement actor, voyage, ship items and cargo. The log is read without a lock: it only
 * ever grows, so a stale read can offer one berth too few, never one too many.
 *
 * @phpstan-import-type CaptainRow from CaptainStore
 *
 * @phpstan-type CompanyOrder array{action:string,officer:string,fork:int,total:int,epoch:int}
 */
final class Wardroom
{
    public const ACTIONS = ['hire', 'release', 'fork', 'pay'];
    private const SINK = 'sink:company';

    public function __construct(
        private readonly CaptainStore $captains,
        private readonly Officers $officers,
        private readonly CompanyNews $news,
        private readonly MarketService $market,
        private readonly MarketBook $book,
        private readonly LogStore $logs,
        private readonly LogRules $log,
        private readonly WorldMap $world,
    ) {
    }

    /** One read when the game opens. Later changes come with the answers that made them. */
    public function read(int $captainId): CompanyState
    {
        return $this->captains->companyOf($captainId);
    }

    /**
     * @param CompanyOrder $order
     *
     * @return array<string,mixed> the receipt; the same command answers it again
     */
    public function order(int $userId, ?int $captainId, string $commandId, array $order): array
    {
        $key = CommandKey::of($commandId, 'company', $order);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            return $db->transactional(function () use ($userId, $captainId, $key, $order): array {
                $visit = $this->market->ashore($userId, $captainId, $key, $order['epoch']);
                if (isset($visit['receipt'])) {
                    return $visit['receipt'];
                }
                [$state, $port, $now] = [$visit['state'], $visit['port'], $visit['now']];
                [$company, $total] = $this->decide($state, $port, $order);
                if ($total !== $order['total']) {
                    throw new MarketRefusal('price_changed', 'The terms changed. Open the wardroom again.', extra: ['total' => $total]);
                }

                return $this->market->settleCompany($state, new Effects(
                    purseDeltaMinor: -$total,
                    receipt: ['settlementId' => $port, 'action' => $order['action'], 'officer' => $order['officer'], 'fork' => $order['fork'], 'total' => $total, 'purseMinor' => $state->purseMinor - $total],
                    ledger: $total > 0 ? [LedgerLine::silver(-$total, self::SINK)] : [],
                    company: $company,
                ), $key, 'company', $now);
            });
        } catch (\DomainException $e) {
            throw new MarketRefusal('company_refused', $e->getMessage());
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'The wardroom is busy. Try again.', 503);
        }
    }

    /**
     * A new visit to a port, inside the docking's transaction: whoever waits in its taverns is found,
     * letters are read, and officers are paid. Most dockings change nothing and write nothing.
     *
     * @param CaptainRow $captain locked before the ship
     */
    public function docked(array $captain, string $port, int $at): void
    {
        $company = $captain['company'];
        if ([] === $company->crew && 0 === $company->owed) {
            $met = $this->officers->metAt($company, $port);
            // A captain may have letters without officers: remember where the last ones were read.
            $letters = $company->port !== $port && $this->officers->lettersDue($company) > 0;
            if ($met !== $company->met || $letters) {
                $next = $company->with(['met' => $met, ...($letters ? ['port' => $port, 'paid' => 0] : [])]);
                $this->captains->keepCompany($captain['id'], $next);
                $this->news->tell($next);
                $this->readLetters($captain['user_id'], $letters ? $next : new CompanyState(), $port, $company->port, $at);
            }

            return;
        }
        if ($company->port === $port && !$company->unpaid) {
            return;
        }
        $ports = $this->world->settlements();
        $from = $ports[$company->port ?? $port]['pos'] ?? $ports[$port]['pos'];
        $metres = hypot($from['x'] - $ports[$port]['pos']['x'], $from['z'] - $ports[$port]['pos']['z']);
        $state = $this->captains->loadLocked($captain, $captain['name'] ?? '');
        $food = [] !== array_intersect_key(array_flip($this->officers->terms['foods']), $state->hold);
        [$paid, $total] = $this->officers->payday($company, $port, $metres, \count($this->logs->find($captain['id'])->entries ?? []), $food, $state->purseMinor);
        $this->readLetters($captain['user_id'], $paid, $port, $company->port, $at);
        $now = \DateTimeImmutable::createFromFormat('U.v', \sprintf('%d.%03d', intdiv($at, 1000), $at % 1000), new \DateTimeZone('UTC'));
        $this->market->settleCompany($state, new Effects(
            purseDeltaMinor: -$total,
            receipt: ['settlementId' => $port, 'total' => $total, 'owedMinor' => $paid->owed, 'purseMinor' => $state->purseMinor - $total],
            ledger: $total > 0 ? [LedgerLine::silver(-$total, self::SINK)] : [],
            company: $paid,
        ), CommandKey::of('server:wages:'.$at, 'wages', []), 'wages', $now ?: throw new \LogicException('Invalid server time.'));
    }

    /**
     * @param CompanyOrder $order
     *
     * @return array{CompanyState,int} the company after the order and what it costs
     */
    private function decide(CaptainState $state, string $port, array $order): array
    {
        $company = $state->company;
        if ('pay' === $order['action']) {
            return $company->owed > 0 ? [$company->with(['owed' => 0, 'unpaid' => false]), $company->owed] : throw new \DomainException('Nothing is owed.');
        }
        if ('release' === $order['action']) {
            return [$this->officers->release($company, $order['officer']), 0];
        }
        if ('fork' === $order['action']) {
            return [$this->officers->specialise($company, $order['officer'], $order['fork']), 0];
        }
        $log = $this->logs->find($state->id);
        $rank = $this->world->settlements()[$port]['rank'];
        $hired = $this->officers->hire($company, $order['officer'], $port, $rank, null === $log ? 0 : $this->log->renown($log), \count($log->entries ?? []));

        return [$hired, $this->officers->signFee($company, $order['officer'])];
    }

    private function readLetters(int $userId, CompanyState $company, string $port, ?string $from, int $at): void
    {
        foreach ($this->officers->letters($company, $port, $from, $this->world->settlements(), $at) as $neighbour) {
            $this->book->observe($userId, $neighbour, $at, 'letter');
        }
    }
}
