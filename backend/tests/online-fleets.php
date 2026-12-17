<?php

declare(strict_types=1);

use App\Captain\CaptainStore;
use App\Economy\FleetBank;
use App\Kernel;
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
foreach (['giver', 'reader', 'book', 'info', 'sound', 'tabs', 'pins', 'bank', 'flag', 'toll', 'away', 'watch', 'hidden', 'resume'] as $case) {
    $tag = $case.$run;
    $email = 'gsea-'.$tag.'@example.com';
    if ('clear' === $argv[2]) {
        $db->delete('user_account', ['email' => $email]);
        continue;
    }
    $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, ?, '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$email, 'Captain '.$tag, password_hash('harbour-'.$tag.'-pass', PASSWORD_BCRYPT)]);
    $userId = (int) $db->lastInsertId();
    $db->insert('fleet_bank', ['user_id' => $userId, 'balance_minor' => 'bank' === $case ? $second : 150000]);
    if ('book' === $case) {
        $db->update('user_account', ['roles' => '["ROLE_ADMIN"]'], ['id' => $userId]);
    }
    if ('toll' === $case) {
        // Start on Trogir's approach, inside the circuit of patrol 17187.
        $db->transactional(static function () use ($userId, $db): void {
            (new CaptainStore($db))->seed($userId, MarketService::LOOK, MarketService::HULL, new DateTimeImmutable('now', new DateTimeZone('UTC')));
            $db->update('captain', ['home_port' => 'gn-3188763'], ['user_id' => $userId]);
        });
    }
    // Venice is patrolled. Give the offline journeys a clear departure in the Ionian Sea.
    if (in_array($case, ['away', 'watch', 'hidden', 'resume'], true)) {
        $captains = new CaptainStore($db);
        $captains->seed($userId, MarketService::LOOK, MarketService::HULL, new DateTimeImmutable('now', new DateTimeZone('UTC')));
        $actor = Actor::captain($userId, (int) $captains->activeId($userId));
        $store = new MovementStore($db);
        $store->withLockedRow($actor, static function (?array $row, int $id) use ($store, $userId, $case): void {
            $intent = Intent::hold(0);
            $t = time() * 1000 - 120000;
            $x = 'watch' === $case ? 219400 : 219300;
            $plan = new Plan($id, 'sea:mediterranean', 1, 1, $t, new Pose($x, -55660, 0, 0), [], $t, 'open', ['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze'], $intent);
            $store->save([
                'id' => $id, 'user_id' => $userId, 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null,
                'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 1,
                'intent_seq' => 0, 'intent' => $intent, 'plan' => $plan, 'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => $t, 'lease_until_ms' => $t,
                'lease_renewed_ms' => $t, 'updated_at_ms' => $t,
            ]);
        }, create: true);
    }
}
