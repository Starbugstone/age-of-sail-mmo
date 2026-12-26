<?php

declare(strict_types=1);

use App\Calling\Commissions;
use App\Kernel;
use App\Market\MarketRefusal;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $time, $command, $offer, $file] = $argv;
Clock::set(new MockClock($time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$commissions = $container->get(Commissions::class);
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
try {
    $receipt = $commissions->order((int) $user, (int) $captain, $command, ['action' => 'finish', 'offer' => $offer, 'end' => 0, 'traits' => [], 'epoch' => 1]);
    echo 'paid '.$receipt['total'];
} catch (MarketRefusal $e) {
    echo $e->reason;
}
