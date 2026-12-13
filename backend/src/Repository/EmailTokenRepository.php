<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\EmailToken;
use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/** @extends ServiceEntityRepository<EmailToken> */
class EmailTokenRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, EmailToken::class);
    }

    public function findOneByHash(string $tokenHash): ?EmailToken
    {
        return $this->findOneBy(['tokenHash' => $tokenHash]);
    }

    public function deleteForUser(User $user, string $purpose): void
    {
        $this->createQueryBuilder('t')
            ->delete()
            ->where('t.user = :user AND t.purpose = :purpose')
            ->setParameter('user', $user)
            ->setParameter('purpose', $purpose)
            ->getQuery()
            ->execute();
    }

    public function deleteExpired(\DateTimeImmutable $now): int
    {
        return (int) $this->createQueryBuilder('t')
            ->delete()
            ->where('t.expiresAt < :now OR t.usedAt IS NOT NULL')
            ->setParameter('now', $now)
            ->getQuery()
            ->execute();
    }
}
