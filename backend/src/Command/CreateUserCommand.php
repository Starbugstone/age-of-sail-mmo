<?php

declare(strict_types=1);

namespace App\Command;

use App\Account\AccountService;
use App\Account\EmailAddress;
use App\Account\RegistrationInput;
use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Repository\UserRepository;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;
use Symfony\Component\Console\Attribute\Argument;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;
use Symfony\Component\Validator\Validator\ValidatorInterface;

/**
 * Creates a confirmed account, typically the first administrator. The password is read from
 * a hidden prompt or from the AOS_PASSWORD environment variable, never from an argument.
 */
#[AsCommand(name: 'app:user:create', description: 'Create a confirmed account (use --admin for an administrator)')]
final class CreateUserCommand
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly UserRepository $users,
        private readonly UserPasswordHasherInterface $hasher,
        private readonly ValidatorInterface $validator,
        private readonly AuditLog $audit,
        private readonly ClockInterface $clock,
    ) {
    }

    public function __invoke(
        SymfonyStyle $io,
        #[Argument('Email address')] string $email,
        #[Argument('Captain name shown in the game', name: 'captain-name')] string $displayName,
        #[Option('Give the account the administrator role')] bool $admin = false,
    ): int {
        $password = getenv('AOS_PASSWORD') ?: $io->askHidden('Password (at least 10 characters)');
        $input = new RegistrationInput($email, AccountService::normalizeDisplayName($displayName), (string) $password);
        $violations = $this->validator->validate($input);
        if (\count($violations) > 0) {
            foreach ($violations as $violation) {
                $io->error($violation->getPropertyPath().': '.$violation->getMessage());
            }

            return Command::INVALID;
        }
        $normalized = EmailAddress::normalize($email);
        if (null !== $this->users->findOneByEmail($normalized) || $this->users->displayNameExists($input->displayName)) {
            $io->error('An account with this email or captain name already exists. Use app:user:set-admin to change its role.');

            return Command::FAILURE;
        }
        $now = $this->clock->now();
        $user = new User($normalized, $input->displayName, $now);
        $user->setPassword($this->hasher->hashPassword($user, $input->password));
        $user->markEmailVerified($now);
        $user->setAdmin($admin);
        $this->em->persist($user);
        $this->audit->record(AuditType::CLI_CREATE_USER, null, $user, ['admin' => $admin]);
        $this->em->flush();
        $io->success(\sprintf('Created %s <%s>%s.', $user->getDisplayName(), $user->getEmail(), $admin ? ' as administrator' : ''));

        return Command::SUCCESS;
    }
}
