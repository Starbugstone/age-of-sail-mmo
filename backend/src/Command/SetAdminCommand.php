<?php

declare(strict_types=1);

namespace App\Command;

use App\Account\EmailAddress;
use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Repository\UserRepository;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Console\Attribute\Argument;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'app:user:set-admin', description: 'Grant or revoke the administrator role of an existing account')]
final class SetAdminCommand
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly UserRepository $users,
        private readonly AuditLog $audit,
    ) {
    }

    public function __invoke(
        SymfonyStyle $io,
        #[Argument('Email address')] string $email,
        #[Option('Remove the role instead of granting it')] bool $revoke = false,
    ): int {
        $user = $this->users->findOneByEmail(EmailAddress::normalize($email));
        if (null === $user) {
            $io->error('No account with this email.');

            return Command::FAILURE;
        }
        if ($revoke && $user->isAdmin() && $this->users->countAdmins() <= 1) {
            $io->error('This is the last administrator.');

            return Command::FAILURE;
        }
        $user->setAdmin(!$revoke);
        $user->endAllSessions();
        $this->audit->record(AuditType::CLI_SET_ADMIN, null, $user, ['admin' => !$revoke]);
        $this->em->flush();
        $io->success(\sprintf('%s is %s an administrator.', $user->getDisplayName(), $revoke ? 'no longer' : 'now'));

        return Command::SUCCESS;
    }
}
