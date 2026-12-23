<?php

declare(strict_types=1);

use App\Kernel;
use App\Market\MarketRefusal;
use App\Story\StoryBook;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $time, $command, $file] = $argv;
Clock::set(new MockClock($time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$book = $container->get(StoryBook::class);
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
try {
    $receipt = $book->choose((int) $user, (int) $captain, $command, ['epoch' => 1, 'encounter' => 'widow-books', 'choice' => 'paid']);
    echo 'paid '.$receipt['silverMinor'];
} catch (MarketRefusal $e) {
    echo $e->reason;
}
