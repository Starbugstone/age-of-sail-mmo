<?php

declare(strict_types=1);

namespace App\Audit;

use App\Entity\AuditEvent;
use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\RequestStack;

/**
 * Writes one audit row. The caller decides whether the row joins its own transaction:
 * record() persists without flushing, recordNow() flushes immediately.
 */
final class AuditLog
{
    private const MAX_CONTEXT_VALUE = 200;

    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
        private readonly RequestStack $requestStack,
    ) {
    }

    /** @param array<string, scalar|null> $context */
    public function record(string $type, ?User $actor = null, ?User $subject = null, array $context = []): void
    {
        $bounded = [];
        foreach (\array_slice($context, 0, 10, true) as $key => $value) {
            $bounded[$key] = \is_string($value) ? mb_substr($value, 0, self::MAX_CONTEXT_VALUE) : $value;
        }
        $this->em->persist(new AuditEvent(
            $this->clock->now(),
            $type,
            $actor,
            $subject,
            $subject?->getDisplayName() ?? $actor?->getDisplayName(),
            $this->requestStack->getMainRequest()?->getClientIp(),
            $bounded,
        ));
    }

    /** @param array<string, scalar|null> $context */
    public function recordNow(string $type, ?User $actor = null, ?User $subject = null, array $context = []): void
    {
        $this->record($type, $actor, $subject, $context);
        $this->em->flush();
    }
}
