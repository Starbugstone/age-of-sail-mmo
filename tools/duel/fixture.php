<?php

declare(strict_types=1);

use App\Economy\LedgerAudit;
use App\Kernel;
use App\Movement\FleetArchive;
use App\Movement\MerchantFleet;
use App\Movement\MovementData;
use App\Movement\Pose;
use App\Movement\Shipping;
use App\Tests\Captains;
use App\Tests\KrakenFleet;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

require dirname(__DIR__, 2).'/backend/tests/bootstrap.php';

if ('cli' !== PHP_SAPI || 'dev' !== getenv('APP_ENV') || 'isolated' !== getenv('AOS_DUEL_FIXTURE')
    || 'db' !== parse_url((string) getenv('DATABASE_URL'), PHP_URL_HOST)
    || '/aosduel' !== parse_url((string) getenv('DATABASE_URL'), PHP_URL_PATH)) {
    throw new LogicException('Use tools/duel/local.sh in the isolated local project.');
}
[$script, $run, $mode] = $argv;
$formation = $argv[3] ?? 'line';
if (!preg_match('/^[a-f0-9]{10}$/D', $run) || !in_array($formation, ['line', 'wide', 'underway', 'escape', 'patrol', 'repairs'], true)) {
    throw new InvalidArgumentException('Invalid trial.');
}
$kernel = new Kernel('dev', false);
$kernel->boot();
$db = $kernel->getContainer()->get('doctrine')->getConnection();
$tag = static fn (int $i): string => 'duel-'.$run.'-'.$i;
$email = static fn (int $i): string => $tag($i).'@example.com';
if ('clear' === $mode) {
    foreach ([0, 1] as $i) {
        $db->delete('user_account', ['email' => $email($i)]);
    }

    return;
}
if ('audit' === $mode) {
    if ((new LedgerAudit($db, Captains::catalog(), dirname(__DIR__, 2).'/shared/data'))->checkAll()) {
        throw new LogicException('Duel trial ledger mismatch.');
    }
    $rows = $db->fetchAllAssociative('SELECT r.duel_id, r.actor_id, r.response FROM duel_action_receipt r JOIN movement_actor m ON m.id = r.actor_id JOIN user_account u ON u.id = m.user_id WHERE u.email IN (?, ?) ORDER BY r.id', [$email(0), $email(1)]);
    $opened = 0;
    $rounds = [];
    foreach ($rows as $row) {
        $answer = json_decode($row['response'], true, flags: JSON_THROW_ON_ERROR);
        $opened += $answer['opened'];
        $rounds[$row['duel_id'].'-'.$row['actor_id']] = $answer['duel']['fired'];
    }
    echo json_encode(['receipts' => count($rows), 'opened' => $opened, 'rounds' => array_sum($rounds)], JSON_THROW_ON_ERROR)."\n";

    return;
}
if ('seed' !== $mode) {
    throw new InvalidArgumentException('Unknown command.');
}
// The patrol trial starts in the centre of a real 160 m circuit. Bring the
// raider roughly abeam after login. Neither NPC positions nor time are fixed.
$patrol = null;
if ('patrol' === $formation) {
    $root = dirname(__DIR__, 2).'/shared/data';
    $shipping = new Shipping($root, new ArrayAdapter(), new MerchantFleet($root, $db), new FleetArchive($db));
    $at = (int) floor(microtime(true) * 1000) + 36000;
    $centre = new Pose(110122, -209138, 0, 0);
    foreach ($shipping->nearbyFleet($centre, $at) as $contact) {
        if (136459 === $contact['ship']['id']) {
            $p = $shipping->position($contact['lane'], $contact['ship'], $at);
            $h = atan2($p['x'] - $centre->x, $p['z'] - $centre->z);
            $patrol = new Pose($centre->x, $centre->z, fmod($h + 3 * M_PI_2, 2 * M_PI), 0);
            break;
        }
    }
    if (!$patrol) {
        throw new LogicException('Patrol 136459 is off station.');
    }
}
// Parallel brigs in the Ionian, 10 km beyond the centre of any scheduled hunt.
// The wide setup puts one battery 18 degrees off the beam. All time, weather,
// movement, weapons and cargo are the same as in an ordinary shared session.
$gap = match ($formation) {
    'wide', 'underway' => 174,
    'escape' => 487,
    default => 78,
};
foreach (['Lucia Bardi', 'Sandro Conti'] as $i => $name) {
    $db->executeStatement("INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at) VALUES (?, ?, ?, '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$email($i), $name, password_hash('harbour-'.$tag($i).'-pass', PASSWORD_BCRYPT)]);
    $id = (int) $db->lastInsertId();
    $h = match ($formation) {
        'wide' => $i ? 0 : deg2rad(18),
        'escape' => $i ? M_PI_2 : 3 * M_PI_2,
        default => 0,
    };
    $pose = $patrol ?? new Pose(163000 + $i * $gap, -43000, $h, 0);
    $now = (int) floor(microtime(true) * 1000);
    if ('repairs' === $formation) {
        // Two jury-rigged brigs at the starter quay. Buying ammunition leaves
        // the second captain short of the full repair, with a genuine ledger.
        $spawn = (new MovementData(dirname(__DIR__, 2).'/shared/data'))->spawn();
        $actor = KrakenFleet::outfit($db, $id, $spawn, $now, $i ? 4 : 0);
        $db->update('captain_ship_item', ['hull_damage' => 65, 'condition_revision' => 1], ['captain_id' => $actor->captainId, 'item_id' => 'hero-merchant']);
    } else {
        KrakenFleet::outfit($db, $id, $pose, $now);
    }
}
