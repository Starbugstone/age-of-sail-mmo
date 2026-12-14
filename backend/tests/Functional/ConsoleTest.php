<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Entity\User;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\Console\Tester\CommandTester;

final class ConsoleTest extends KernelTestCase
{
    use ClockSensitiveTrait;

    public function testKernelRunsInUtc(): void
    {
        date_default_timezone_set('Europe/Paris');
        self::bootKernel();
        self::assertSame('UTC', date_default_timezone_get());
    }

    public function testCreateAdmin(): void
    {
        $tester = $this->command('app:user:create');
        putenv('AOS_PASSWORD=correct horse battery');
        try {
            $tester->execute(['email' => 'Admin@Example.test', 'captain-name' => 'Harbour Master', '--admin' => true]);
            $tester->assertCommandIsSuccessful();
            $tester->execute(['email' => 'admin@example.test', 'captain-name' => 'Someone']);
            self::assertSame(1, $tester->getStatusCode(), 'Duplicates are refused.');
        } finally {
            putenv('AOS_PASSWORD');
        }
        /** @var EntityManagerInterface $em */
        $em = self::getContainer()->get(EntityManagerInterface::class);
        $user = $em->getRepository(User::class)->findOneBy(['email' => 'admin@example.test']);
        self::assertInstanceOf(User::class, $user);
        self::assertTrue($user->isAdmin());
        self::assertTrue($user->isEmailVerified());

        $revoke = $this->command('app:user:set-admin');
        $revoke->execute(['email' => 'admin@example.test', '--revoke' => true]);
        self::assertSame(1, $revoke->getStatusCode(), 'The last administrator stays.');
    }

    public function testCronDeletesOldRowsAndRecordsASample(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        self::bootKernel();
        /** @var Connection $db */
        $db = self::getContainer()->get(Connection::class);
        $db->executeStatement("INSERT INTO audit_event (occurred_at, type, context) VALUES ('2026-08-01 00:00:00', 'auth.login', '[]'), ('2026-12-12 00:00:00', 'auth.login', '[]')");

        $tester = $this->command('app:cron:run');
        $tester->execute([]);
        $tester->assertCommandIsSuccessful();
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM audit_event'));
        self::assertSame('2026-12-13 12:00:00', $db->fetchOne('SELECT sampled_at FROM online_sample'));
    }

    public function testSimulatorRefusesOutsideDev(): void
    {
        $tester = $this->command('app:dev:simulate-presence');
        $tester->execute([]);
        self::assertSame(1, $tester->getStatusCode());
    }

    private function command(string $name): CommandTester
    {
        $application = new Application(self::bootKernel());

        return new CommandTester($application->find($name));
    }
}
