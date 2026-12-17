<?php

declare(strict_types=1);

use App\Kernel;
use Doctrine\DBAL\Connection;

require __DIR__.'/bootstrap.php';

// Local Playwright accounts can afford a second captain without trading for hours.
$kernel = new Kernel('dev', false);
$kernel->boot();
/** @var Connection $db */
$db = $kernel->getContainer()->get('doctrine')->getConnection();
$run = $argv[1];
if (!preg_match('/^[a-f0-9]{10}$/D', $run)) {
    throw new InvalidArgumentException('Invalid journey id.');
}
foreach (['info', 'sound', 'tabs', 'pins', 'bank', 'flag'] as $case) {
    $tag = $case.$run;
    $email = 'gsea-'.$tag.'@example.com';
    if ('clear' === $argv[2]) {
        $db->delete('user_account', ['email' => $email]);
        continue;
    }
    $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, ?, '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$email, 'Captain '.$tag, password_hash('harbour-'.$tag.'-pass', PASSWORD_BCRYPT)]);
    $db->insert('fleet_bank', ['user_id' => $db->lastInsertId(), 'balance_minor' => 150000]);
}
