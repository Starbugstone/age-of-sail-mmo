<?php

declare(strict_types=1);

use App\Kernel;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $time, $command, $file] = $argv;
Clock::set(new MockClock($time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$market = $container->get(MarketService::class);
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
try {
    $market->trade((int) $user, (int) $captain, 'gn-3164603', $command, [
        'epoch' => 2, 'commodity' => 'hero-merchant', 'side' => 'repair', 'units' => 9,
        'total' => 900, 'hullBefore' => 72, 'conditionRevision' => 2,
    ]);
    echo 'repaired';
} catch (MarketRefusal $e) {
    echo $e->reason;
}
