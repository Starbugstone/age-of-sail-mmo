<?php

declare(strict_types=1);

namespace App\Tests;

use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\ItemGrant;
use App\Economy\Ledger;
use App\Economy\LedgerLine;
use App\Market\MarketService;
use App\Movement\Actor;
use App\Movement\Intent;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Shipyard\Refits;
use Doctrine\DBAL\Connection;

/** Synthetic captains for the local concurrency and browser trials, with auditable cargo. */
final class KrakenFleet
{
    public static function outfit(Connection $db, int $user, Pose $pose, int $now, int $pairs = 4): Actor
    {
        return $db->transactional(static function () use ($db, $user, $pose, $now, $pairs): Actor {
            $time = new \DateTimeImmutable('@'.intdiv($now, 1000));
            $captains = new CaptainStore($db);
            if (!$captains->seed($user, MarketService::LOOK, MarketService::HULL, $time)) {
                throw new \LogicException('The local fixture needs an empty test account.');
            }
            $root = $captains->lockForUser($user) ?? throw new \LogicException('No test captain.');
            $state = $captains->loadLocked($root, 'Trial');
            $ledger = new Ledger($db);
            $orders = ['create' => new Effects(purseDeltaMinor: 30000, itemsAdded: [new ItemGrant(MarketService::HULL, 0)], receipt: ['startingPurseMinor' => 30000], ledger: [LedgerLine::silver(30000, 'grant:start')])];
            $fittings = new Refits(Captains::catalog());
            foreach (['gun-4-1' => 6400, 'gun-6-2' => 9600, 'gun-4-3' => 6400] as $item => $price) {
                $orders['refit-'.$item] = new Effects(purseDeltaMinor: -$price, itemsAdded: [new ItemGrant($item, $price)], receipt: ['settlementId' => 'gn-3164603', 'itemId' => $item, 'total' => $price], ledger: [LedgerLine::silver(-$price, 'shipyard:gn-3164603')]);
            }
            if ($pairs) {
                foreach (['powder' => 480, 'shot' => 360] as $good => $price) {
                    $total = $price * $pairs;
                    $orders['market-'.$good] = new Effects(purseDeltaMinor: -$total, cargoDeltas: ['hold' => [$good => $pairs]], receipt: ['settlementId' => 'gn-3164603', 'commodity' => $good, 'side' => 'buy', 'total' => $total, 'units' => $pairs], ledger: [
                        LedgerLine::silver(-$total, 'market:gn-3164603'), new LedgerLine('hold', $good, $pairs, 'market:gn-3164603'),
                    ]);
                }
            }
            foreach ($orders as $tag => $effects) {
                $kind = explode('-', $tag)[0];
                $key = CommandKey::of('server:trial:'.$tag, $kind, []);
                $next = $effects->applyTo($state);
                $captains->write($state, $next, $effects, $time);
                $receipt = $captains->insertReceipt($state->id, $key, $kind, $effects->receipt ?? [], $next->revision, $time);
                $ledger->append($state, $receipt, $effects->ledger, $time);
                if ('market' === $kind && isset($effects->receipt['commodity'], $effects->receipt['total'])) {
                    $captains->setCost($state->id, 'hold', (string) $effects->receipt['commodity'], (int) $effects->receipt['total']);
                }
                $state = $next;
            }
            $actor = Actor::captain($user, $state->id);
            $movement = new MovementStore($db);
            $movement->withLockedRow($actor, static function (?array $row, int $id) use ($movement, $pose, $state, $now, $pairs, $fittings): void {
                $intent = Intent::hold($pose->h);
                $t = $now - 10000;
                $plan = new Plan($id, 'sea:mediterranean', 1, 1, $t, $pose, [], $t, 'open', ['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze'], $intent);
                $movement->save([
                    'id' => $id, 'user_id' => $state->userId, 'captain_id' => $state->id, 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null,
                    'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => (int) round(($fittings->mass($state) + 75 * $pairs) / 120),
                    'refits' => Refits::of($state), 'epoch' => 1, 'revision' => 1, 'intent_seq' => 0, 'intent' => $intent, 'plan' => $plan,
                    'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => $t, 'lease_until_ms' => $t, 'lease_renewed_ms' => $t, 'updated_at_ms' => $t,
                ]);
            }, create: true);

            return $actor;
        });
    }
}
