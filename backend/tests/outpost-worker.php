<?php

declare(strict_types=1);

use App\Kernel;
use App\Market\MarketRefusal;
use App\Market\OutpostService;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $time, $command, $units, $file] = $argv;
Clock::set(new MockClock($time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$outposts = $container->get(OutpostService::class);
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
try {
    $receipt = $outposts->sell((int) $user, (int) $captain, 'sant-andrea', $command, [
        'commodity' => 'grain', 'units' => (int) $units, 'epoch' => 1, 'minTotal' => 0,
    ]);
    echo json_encode(['total' => $receipt['total'], 'stockAfter' => $receipt['stockAfter']], JSON_THROW_ON_ERROR);
} catch (MarketRefusal $e) {
    echo $e->reason;
}
