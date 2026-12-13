<?php

declare(strict_types=1);

namespace App\Settings;

/**
 * The guest play switch as the admin panel shows it. $changedAt and the account are null while
 * no administrator has changed the default. $changedByName is null when the account that made
 * the change was deleted.
 */
final class GuestPlay
{
    public function __construct(
        public readonly bool $enabled,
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
