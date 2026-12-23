<?php

declare(strict_types=1);

use App\Kernel;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $time, $command, $port, $units, $file] = $argv;
$_ENV['MARKET_EVENTS'] = $_SERVER['MARKET_EVENTS'] = '1';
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
    $receipt = $market->trade((int) $user, (int) $captain, $port, $command, ['commodity' => 'grain', 'side' => 'sell', 'units' => (int) $units, 'epoch' => 1, 'minTotal' => 1]);
    echo 'sold '.$receipt['units'].' for '.($receipt['crisis'] ?? 'nobody');
} catch (MarketRefusal $e) {
    echo $e->reason;
}
