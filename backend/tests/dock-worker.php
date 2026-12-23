<?php

declare(strict_types=1);

use App\Kernel;
use App\Movement\Actor;
use App\Movement\MovementService;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

Clock::set(new MockClock($argv[3]));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$service = $container->get(MovementService::class);
$actor = Actor::captain((int) $argv[1], (int) $argv[2]);
$join = $service->join($actor, 'sea:mediterranean', 'hero-merchant');
echo "joined\n";
fgets(\STDIN); // Dock when the test says so, or at once when it sends nothing.
$service->dock($actor, $join['epoch'] ?? throw new LogicException('New captain has an unfinished voyage.'), 'gn-3164603');
