<?php

declare(strict_types=1);

use App\Captain\CaptainStore;
use App\Economy\FleetBank;
use App\Kernel;
use App\Market\MarketService;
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
foreach (['info', 'sound', 'tabs', 'pins', 'bank', 'flag', 'toll'] as $case) {
    $tag = $case.$run;
    $email = 'gsea-'.$tag.'@example.com';
    if ('clear' === $argv[2]) {
        $db->delete('user_account', ['email' => $email]);
        continue;
    }
    $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, ?, '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$email, 'Captain '.$tag, password_hash('harbour-'.$tag.'-pass', PASSWORD_BCRYPT)]);
    $id = (int) $db->lastInsertId();
    if ('toll' === $case) {
        // Start on Trogir's approach, inside the circuit of patrol 17187.
        $db->transactional(static function () use ($id, $db): void {
            (new CaptainStore($db))->seed($id, MarketService::LOOK, MarketService::HULL, new DateTimeImmutable('now', new DateTimeZone('UTC')));
            $db->update('captain', ['home_port' => 'gn-3188763'], ['user_id' => $id]);
        });
    }
    $db->insert('fleet_bank', ['user_id' => $id, 'balance_minor' => 'bank' === $case ? $second : 150000]);
}
