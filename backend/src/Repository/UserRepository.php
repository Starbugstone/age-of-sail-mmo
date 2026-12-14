<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;
use Symfony\Component\Security\Core\User\PasswordAuthenticatedUserInterface;
use Symfony\Component\Security\Core\User\PasswordUpgraderInterface;

/** @extends ServiceEntityRepository<User> */
class UserRepository extends ServiceEntityRepository implements PasswordUpgraderInterface
{
    public const FILTER_ALL = 'all';
    public const FILTER_UNVERIFIED = 'unverified';
    public const FILTER_SUSPENDED = 'suspended';
    public const FILTER_ADMIN = 'admin';
    public const FILTERS = [self::FILTER_ALL, self::FILTER_UNVERIFIED, self::FILTER_SUSPENDED, self::FILTER_ADMIN];

    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, User::class);
    }

    public function findOneByEmail(string $normalizedEmail): ?User
    {
        return $this->findOneBy(['email' => $normalizedEmail]);
    }

    /** Taken by an account or by any named captain: both are names other players see (docs/captains.md). */
    public function displayNameExists(string $displayName): bool
    {
        return null !== $this->findOneBy(['displayName' => $displayName])
            || false !== $this->getEntityManager()->getConnection()->fetchOne('SELECT 1 FROM captain WHERE name = ?', [$displayName]);
    }

    public function upgradePassword(PasswordAuthenticatedUserInterface $user, string $newHashedPassword): void
    {
        if (!$user instanceof User) {
            return;
        }
        $user->setPassword($newHashedPassword);
        $this->getEntityManager()->flush();
    }

    public function countAdmins(): int
    {
        return (int) $this->getEntityManager()->getConnection()->fetchOne(
            "SELECT COUNT(*) FROM user_account WHERE JSON_CONTAINS(roles, '\"ROLE_ADMIN\"')",
        );
    }

    /**
     * One page of accounts, newest first. Keyset pagination on the id keeps every page bounded.
     *
     * @return list<User>
     */
    public function search(string $query, string $filter, ?int $beforeId, int $limit): array
    {
        $qb = $this->createQueryBuilder('u')->orderBy('u.id', 'DESC')->setMaxResults($limit);
        $query = trim($query);
        if ('' !== $query) {
            $like = addcslashes(mb_strtolower($query), '%_\\').'%';
            $qb->andWhere('u.email LIKE :q OR u.displayName LIKE :q')->setParameter('q', $like);
        }
        if (null !== $beforeId) {
            $qb->andWhere('u.id < :before')->setParameter('before', $beforeId);
        }
        match ($filter) {
            self::FILTER_UNVERIFIED => $qb->andWhere('u.emailVerifiedAt IS NULL'),
            self::FILTER_SUSPENDED => $qb->andWhere('u.suspendedAt IS NOT NULL'),
            self::FILTER_ADMIN => $qb->andWhere('u.roles LIKE :admin')->setParameter('admin', '%"ROLE_ADMIN"%'),
            default => null,
        };

        /** @var list<User> */
        return $qb->getQuery()->getResult();
    }
}
