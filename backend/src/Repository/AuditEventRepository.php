<?php

declare(strict_types=1);

namespace App\Repository;

use App\Entity\AuditEvent;
use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/** @extends ServiceEntityRepository<AuditEvent> */
class AuditEventRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, AuditEvent::class);
    }

    /**
     * Newest first, keyset-paginated on the id.
     *
     * @return list<AuditEvent>
     */
    public function search(?string $typePrefix, ?User $user, ?int $beforeId, int $limit): array
    {
        $qb = $this->createQueryBuilder('e')
            ->leftJoin('e.actor', 'a')->addSelect('a')
            ->leftJoin('e.subject', 's')->addSelect('s')
            ->orderBy('e.id', 'DESC')
            ->setMaxResults($limit);
        if (null !== $typePrefix && '' !== $typePrefix) {
            $qb->andWhere('e.type LIKE :type')->setParameter('type', addcslashes($typePrefix, '%_\\').'%');
        }
        if (null !== $user) {
            $qb->andWhere('e.subject = :user OR e.actor = :user')->setParameter('user', $user);
        }
        if (null !== $beforeId) {
            $qb->andWhere('e.id < :before')->setParameter('before', $beforeId);
        }

        /** @var list<AuditEvent> */
        return $qb->getQuery()->getResult();
    }

    /** Deletes in batches so one cron run never holds a long lock on the table. */
    public function deleteOlderThan(\DateTimeImmutable $cutoff, int $batchSize = 5000): int
    {
        $connection = $this->getEntityManager()->getConnection();
        $deleted = 0;
        do {
            $n = (int) $connection->executeStatement(
                'DELETE FROM audit_event WHERE occurred_at < ? ORDER BY id LIMIT '.$batchSize,
                [$cutoff->format('Y-m-d H:i:s')],
            );
            $deleted += $n;
        } while ($n === $batchSize);

        return $deleted;
    }
}
