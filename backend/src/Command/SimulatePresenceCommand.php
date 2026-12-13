<?php

declare(strict_types=1);

namespace App\Command;

use App\Entity\User;
use App\Presence\PresenceReport;
use App\Presence\PresenceService;
use App\Repository\UserRepository;
use App\World\WorldMap;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

/**
 * Development aid for the admin world view: test captains (example.test addresses) sail
 * between the two lab harbours through the same PresenceService as real clients. Refuses to
 * run outside the dev environment.
 */
#[AsCommand(name: 'app:dev:simulate-presence', description: 'Dev only: move test captains so the admin world view has something to show')]
final class SimulatePresenceCommand
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly UserRepository $users,
        private readonly UserPasswordHasherInterface $hasher,
        private readonly PresenceService $presence,
        private readonly WorldMap $world,
        private readonly ClockInterface $clock,
        #[Autowire('%kernel.environment%')] private readonly string $environment,
    ) {
    }

    public function __invoke(
        SymfonyStyle $io,
        #[Option('Number of test captains (1-20)')] int $players = 6,
        #[Option('Seconds to run')] int $duration = 120,
    ): int {
        if ('dev' !== $this->environment) {
            $io->error('This command only runs with APP_ENV=dev.');

            return Command::FAILURE;
        }
        $players = max(1, min(20, $players));
        $captains = array_map(fn (int $i): User => $this->captain($i), range(1, $players));
        $settlements = $this->world->region()['settlements'];
        if (\count($settlements) < 2) {
            $io->error('The world needs two settlements.');

            return Command::FAILURE;
        }
        [$a, $b] = [$settlements[0]['harbour'], $settlements[1]['harbour']];
        $io->writeln(\sprintf('Sailing %d test captains for %d s. Open /admin/world.', $players, $duration));

        $start = $this->clock->now()->getTimestamp();
        while ($this->clock->now()->getTimestamp() - $start < $duration) {
            $t = (float) ($this->clock->now()->getTimestamp() - $start);
            foreach ($captains as $i => $captain) {
                $this->presence->report($captain, $this->position($i, $t, $a, $b, $settlements));
            }
            $this->em->clear();
            $captains = array_map(fn (User $u): User => $this->users->find($u->getId()) ?? $u, $captains);
            $this->clock->sleep(3);
        }
        $io->success('Done. Test captains go offline when their lease expires.');

        return Command::SUCCESS;
    }

    /**
     * Captain 0 waits in the first port; the others sail back and forth between harbours on
     * a bent course at about 20 m/s (inside the plausibility limit), each with a phase offset.
     *
     * @param array{x: float, z: float}                                                                                 $a
     * @param array{x: float, z: float}                                                                                 $b
     * @param list<array{id: string, name: string, pos: array{x: float, z: float}, harbour: array{x: float, z: float}}> $settlements
     */
    private function position(int $i, float $t, array $a, array $b, array $settlements): PresenceReport
    {
        if (0 === $i) {
            return new PresenceReport('port:'.$settlements[0]['id'], 4.0 * sin($t / 10), 12.0 * cos($t / 10), 0.0, 0.0);
        }
        $length = hypot($b['x'] - $a['x'], $b['z'] - $a['z']);
        $period = 2 * $length / 20.0;
        $phase = fmod($t / $period + $i / 7, 1.0);
        $s = $phase < 0.5 ? $phase * 2 : 2 - $phase * 2;
        $bend = sin($s * M_PI) * (300 + 80 * $i) * ($i % 2 ? 1 : -1);
        $dx = ($b['x'] - $a['x']) / $length;
        $dz = ($b['z'] - $a['z']) / $length;
        $x = $a['x'] + ($b['x'] - $a['x']) * $s - $dz * $bend;
        $z = $a['z'] + ($b['z'] - $a['z']) * $s + $dx * $bend;
        $heading = rad2deg(atan2($dx, $dz)) + ($phase < 0.5 ? 0 : 180);

        return new PresenceReport('sea:'.$this->world->region()['id'], $x, $z, $heading, 38.9);
    }

    private function captain(int $i): User
    {
        $email = \sprintf('test-captain-%02d@example.test', $i);
        $user = $this->users->findOneByEmail($email);
        if (null === $user) {
            $user = new User($email, \sprintf('Test Captain %02d', $i), $this->clock->now());
            $user->setPassword($this->hasher->hashPassword($user, bin2hex(random_bytes(16))));
            $user->markEmailVerified($this->clock->now());
            $this->em->persist($user);
            $this->em->flush();
        }

        return $user;
    }
}
