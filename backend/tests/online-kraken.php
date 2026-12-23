<?php

declare(strict_types=1);

use App\Economy\LedgerAudit;
use App\Kernel;
use App\Kraken\Schedule;
use App\Movement\Pose;
use App\Tests\KrakenFleet;
use Doctrine\DBAL\Connection;

require __DIR__.'/bootstrap.php';

// The only writable schedule is the temporary file in tools/kraken/local.sh's project.
// Keep test accounts and clock settings off both a shared dev database and the public API.
$config = '/tmp/kraken-fixture/kraken-online.json';
if ('cli' !== PHP_SAPI || 'dev' !== getenv('APP_ENV') || 'isolated' !== getenv('AOS_KRAKEN_FIXTURE')
    || 'db' !== parse_url((string) getenv('DATABASE_URL'), PHP_URL_HOST) || !is_file($config)) {
    throw new LogicException('Run the Kraken fixture through tools/kraken/local.sh.');
}
$kernel = new Kernel('dev', false);
$kernel->boot();
/** @var Connection $db */
$db = $kernel->getContainer()->get('doctrine')->getConnection();
[$script, $run, $mode, $count, $formation, $lead] = $argv;
$size = (int) $count;
if (!preg_match('/^[a-f0-9]{10}$/D', $run) || $size < 1 || $size > 12 || !in_array($formation, ['line', 'sailing', 'phone', 'journey', 'escape'], true)) {
    throw new InvalidArgumentException('Invalid trial.');
}
$tag = static fn (int $i): string => 'brig-'.$run.'-'.$i;
$email = static fn (int $i): string => $tag($i).'@example.com';
// Retreat detaches movement_actor immediately. The participant row remains through settlement.
$id = (int) $db->fetchOne('SELECT p.starts_ms FROM encounter_participant p JOIN movement_actor m ON m.id = p.actor_id JOIN user_account u ON u.id = m.user_id WHERE u.email = ?', [$email(0)]);
if ('clear' === $mode) {
    if ($id) {
        $db->delete('encounter', ['starts_ms' => $id]);
    }
    for ($i = 0; $i < $size; ++$i) {
        $db->delete('user_account', ['email' => $email($i)]);
    }

    return;
}
if ('audit' === $mode) {
    $paid = $db->fetchFirstColumn('SELECT share_minor FROM encounter_settlement WHERE starts_ms = ? AND paid_ms IS NOT NULL', [$id]);
    $audit = new LedgerAudit($db, App\Tests\Captains::catalog(), dirname(__DIR__, 2).'/shared/data');
    if ($audit->checkAll() || count($paid) !== $size) {
        throw new LogicException('Ledger mismatch or missing settlements.');
    }

    return;
}
if ('seed' !== $mode) {
    throw new InvalidArgumentException('Unknown command.');
}
// Choose a fixed Ionian slot. Stretch only the period of the fixture schedule to align
// that slot with the wall clock. Warning, reload, movement, lease and payout times are real.
$dir = dirname(__DIR__, 2).'/shared/data';
$seed = (string) getenv('MARKET_EVENT_SEED');
$schedule = new Schedule($dir, $seed);
$slot = 60;
while ('Ionian Sea' !== $schedule->window($slot)['name'] && $slot < 120) {
    ++$slot;
}
$rules = $schedule->rules;
$jitter = $schedule->window($slot)['startsMs'] - $slot * $rules['periodMs'];
$now = (int) floor(microtime(true) * 1000);
$rules['periodMs'] = intdiv($now + (int) $lead * 1000 - $jitter, $slot);
$rules['maxParticipants'] = $size;
file_put_contents($config, json_encode($rules, JSON_THROW_ON_ERROR));
$window = (new Schedule($dir, $seed))->window($slot);
if (abs($now + 1000 * (int) $lead - $window['startsMs']) > 120 || 'Ionian Sea' !== $window['name']) {
    throw new LogicException('Check the local fixture mount.');
}
for ($i = 0; $i < $size; ++$i) {
    $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, ?, '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$email($i), 'Brig '.($i + 1).' '.$run, password_hash('harbour-'.$tag($i).'-pass', PASSWORD_BCRYPT)]);
    $user = (int) $db->lastInsertId();
    $dx = -34 * $i;
    $dz = $h = 0;
    if ('escape' === $formation) {
        $dz = $i ? 0 : 670;
    } elseif ('sailing' === $formation || 'phone' === $formation) {
        $angle = 2 * M_PI * $i / $size;
        $dx = 140 * sin($angle);
        $dz = 140 * cos($angle);
        $h = $angle + M_PI;
    }
    KrakenFleet::outfit($db, $user, new Pose($window['x'] + $dx, $window['z'] + $dz, $h, 0), $now);
}
echo json_encode($window, JSON_THROW_ON_ERROR)."\n";
