<?php

declare(strict_types=1);

use App\Duel\Orders;
use App\Economy\CommandAborted;
use App\Faction\TollService;
use App\Kernel;
use App\Movement\Actor;
use App\Movement\Json;
use App\Movement\MovementException;
use App\Movement\MovementService;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $time, $body, $file] = $argv;
Clock::set(new MockClock('@'.$time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$movement = $container->get(MovementService::class);
$orders = $container->get(Orders::class);
$actor = Actor::captain((int) $user, (int) $captain);
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
try {
    $reply = match ($body) {
        'join' => $movement->join($actor, 'sea:mediterranean', 'hero-merchant'),
        'sync' => $movement->sync($actor, 2),
        'refuse' => $container->get(TollService::class)->answer((int) $user, (int) $captain, [
            'epoch' => 2, 'issuedMs' => (int) $time * 1000, 'targetId' => -136459,
            'action' => 'refuse', 'commandId' => 'duplicate-patrol-refusal',
        ]),
        default => $orders->submit($actor, Json::decode($body)),
    };
    echo json_encode($reply, JSON_THROW_ON_ERROR);
} catch (MovementException|CommandAborted $e) {
    echo json_encode(['error' => $e->errorCode], JSON_THROW_ON_ERROR);
}
