<?php

declare(strict_types=1);

namespace App\Settings;

/** The global captain limit as the admin panel shows it; the change fields are null while it is the default. */
final class CaptainLimit
{
    public function __construct(
        public readonly int $limit,
        public readonly ?\DateTimeImmutable $changedAt = null,
        public readonly ?int $changedById = null,
        public readonly ?string $changedByName = null,
    ) {
    }

    public function isDefault(): bool
    {
        return null === $this->changedAt;
    }
}
