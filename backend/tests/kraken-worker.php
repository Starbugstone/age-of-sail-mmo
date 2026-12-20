<?php

declare(strict_types=1);

use App\Entity\User;
use App\Kernel;
use App\Kraken\Orders;
use App\Movement\Actor;
use App\Movement\MovementService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Component\Clock\Clock;
use Symfony\Component\Clock\MockClock;

require __DIR__.'/bootstrap.php';

[$script, $user, $captain, $window, $stage, $file] = $argv;
$time = intdiv((int) $window, 1000) + ['join' => 0, 'busy' => 2, 'fire' => 5, 'resolve' => 7][$stage];
Clock::set(new MockClock('@'.$time));
$kernel = new Kernel('test', true);
$kernel->boot();
/** @var Psr\Container\ContainerInterface $container */
$container = $kernel->getContainer()->get('test.service_container'); // @phpstan-ignore symfonyContainer.serviceNotFound (available only in test)
$movement = $container->get(MovementService::class);
$orders = $container->get(Orders::class);
$actor = Actor::captain((int) $user, (int) $captain);
if ('join' === $stage) {
    $movement->join($actor, 'sea:mediterranean', 'hero-merchant');
}
$barrier = fopen($file, 'rb');
echo "ready\n";
if (!$barrier || !flock($barrier, LOCK_SH)) {
    throw new LogicException('Missing local race barrier.');
}
if ('busy' === $stage) {
    $account = $container->get(EntityManagerInterface::class)->find(User::class, (int) $user);
    $client = new KernelBrowser($kernel);
    $client->loginUser($account ?? throw new LogicException('Missing test captain.'));
    $client->jsonRequest('POST', '/api/v1/movement/intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 10, 'sails' => 'full', 'rowing' => false]);
    $response = $client->getResponse();
    $body = json_decode((string) $response->getContent(), true, flags: JSON_THROW_ON_ERROR);
    if (503 !== $response->getStatusCode() || 'busy' !== ($body['error']['code'] ?? null) || '1' !== $response->headers->get('Retry-After')) {
        throw new LogicException('Expected a retryable helm refusal, got '.$response->getStatusCode().' '.($body['error']['code'] ?? 'unknown'));
    }
} elseif ('fire' === $stage) {
    $orders->submit($actor, ['id' => (int) $window, 'epoch' => 2, 'revision' => 1, 'order' => 'fire', 'commandId' => 'kraken-parallel-'.str_pad($captain, 8, '0', STR_PAD_LEFT)]);
} else {
    $movement->sync($actor, 2);
    if ('resolve' === $stage) {
        $orders->settle((int) $window);
    }
}
