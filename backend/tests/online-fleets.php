<?php

declare(strict_types=1);

use App\Calling\CallingRecord;
use App\Calling\TaskState;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\FleetBank;
use App\Economy\ItemGrant;
use App\Economy\Ledger;
use App\Economy\LedgerLine;
use App\Kernel;
use App\Log\LogStore;
use App\Market\MarketService;
use App\Movement\Actor;
use App\Movement\Intent;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\Pose;
use Doctrine\DBAL\Connection;

require __DIR__.'/bootstrap.php';

// Local Playwright accounts can afford a second captain without trading for hours.
$kernel = new Kernel('dev', false);
$kernel->boot();
/** @var Connection $db */
$db = $kernel->getContainer()->get('doctrine')->getConnection();
// The transfer journey needs an empty bank after the second commission.
$second = (new FleetBank($db, dirname(__DIR__, 2).'/shared/data'))->costFor(1);
$run = $argv[1];
if (!preg_match('/^[a-f0-9]{10}$/D', $run)) {
    throw new InvalidArgumentException('Invalid journey id.');
}
foreach (['giver', 'reader', 'book', 'info', 'sound', 'tabs', 'pins', 'bank', 'flag', 'toll', 'away', 'watch', 'hidden', 'resume', 'fort', 'again', 'work'] as $case) {
    $tag = $case.$run;
    $email = 'gsea-'.$tag.'@example.com';
    if ('clear' === $argv[2]) {
        $db->delete('user_account', ['email' => $email]);
        continue;
    }
    $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, ?, '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$email, 'Captain '.$tag, password_hash('harbour-'.$tag.'-pass', PASSWORD_BCRYPT)]);
    $userId = (int) $db->lastInsertId();
    $db->insert('fleet_bank', ['user_id' => $userId, 'balance_minor' => 'bank' === $case ? $second : 150000]);
    // Raider 136459 circles the offshore toll fixture. Offline journeys start in the Ionian Sea.
    // The provisions journey lies off Fort Sant'Andrea with grain aboard.
    if (in_array($case, ['toll', 'away', 'watch', 'hidden', 'resume', 'fort', 'work'], true)) {
        $captains = new CaptainStore($db);
        $captains->seed($userId, MarketService::LOOK, MarketService::HULL, new DateTimeImmutable('now', new DateTimeZone('UTC')));
        $captainId = (int) $captains->activeId($userId);
        $actor = Actor::captain($userId, $captainId);
        if (in_array($case, ['fort', 'work'], true)) {
            $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
            $state = $captains->loadLocked($captains->lockForUser($userId) ?? throw new LogicException('No test captain.'), 'Journey');
            foreach ([
                'create' => new Effects(purseDeltaMinor: 30000, itemsAdded: [new ItemGrant(MarketService::HULL, 0)], receipt: ['startingPurseMinor' => 30000], ledger: [LedgerLine::silver(30000, 'grant:start')]),
                ...('work' === $case ? [] : ['market' => new Effects(purseDeltaMinor: -2400, cargoDeltas: ['hold' => ['grain' => 12]], receipt: ['settlementId' => 'gn-3164603', 'commodity' => 'grain', 'side' => 'buy', 'total' => 2400, 'units' => 12], ledger: [
                    LedgerLine::silver(-2400, 'market:gn-3164603'), new LedgerLine('hold', 'grain', 12, 'market:gn-3164603'),
                ])]),
            ] as $kind => $effects) {
                $next = $effects->applyTo($state);
                $captains->write($state, $next, $effects, $now);
                $receipt = $captains->insertReceipt($captainId, CommandKey::of('server:journey:'.$kind, $kind, []), $kind, $effects->receipt ?? [], $next->revision, $now);
                (new Ledger($db))->append($state, $receipt, $effects->ledger, $now);
                $state = $next;
            }
            if ('fort' === $case) {
                $captains->setCost($captainId, 'hold', 'grain', 2400);
            }
        }
        // The commissions journey starts off Venice, back from an errand with one thing left to decide.
        if ('work' === $case) {
            $db->update('captain', ['calling' => json_encode(new CallingRecord(1, ['trader' => 1]), \JSON_THROW_ON_ERROR)], ['id' => $captainId]);
            $logs = new LogStore($db);
            $logs->open($captainId);
            $logs->saveTask($captainId, new TaskState(3, [
                'key' => 'gn-3164603/1/hop', 'work' => 'rope-samples', 'span' => 'hop', 'home' => 'gn-3164603', 'there' => 'gn-3181402', 'near' => null,
                'good' => null, 'km' => 12, 'nearKm' => 0, 'until' => 1, 'leg' => 1, 'count' => 0, 'crews' => [], 'end' => null,
            ]));
            continue;
        }
        $store = new MovementStore($db);
        $store->withLockedRow($actor, static function (?array $row, int $id) use ($store, $userId, $case): void {
            $intent = Intent::hold(0);
            $t = time() * 1000 - 120000;
            [$x, $z] = match ($case) {
                'toll' => [110122, -209138], 'fort' => [-229205, 827842], 'watch' => [219400, -55660], default => [219300, -55660],
            };
            $plan = new Plan($id, 'sea:mediterranean', 1, 1, $t, new Pose($x, $z, 0, 0), [], $t, 'open', ['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze'], $intent);
            $store->save([
                'id' => $id, 'user_id' => $userId, 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null,
                'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 1,
                'intent_seq' => 0, 'intent' => $intent, 'plan' => $plan, 'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => $t, 'lease_until_ms' => $t,
                'lease_renewed_ms' => $t, 'updated_at_ms' => $t,
            ]);
        }, create: true);
    }
}
