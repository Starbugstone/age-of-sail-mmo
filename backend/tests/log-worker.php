<?php

declare(strict_types=1);

use App\Kernel;
use App\Log\Logbook;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $captain, $time, $file] = $argv;
Clock::set(new MockClock($time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$log = $container->get(Logbook::class);
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
$page = $log->update((int) $captain, 0);
echo json_encode(['total' => $page['total'], 'counters' => $page['counters']], JSON_THROW_ON_ERROR);
