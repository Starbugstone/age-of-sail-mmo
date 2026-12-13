<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One run-time game setting (App\Settings\GameSettings). Written and read with DBAL; the
 * entity exists so migrations and schema validation know the table. updated_at is UTC.
 */
#[ORM\Entity]
#[ORM\Table(name: 'game_setting')]
class GameSetting
{
    #[ORM\Id]
    #[ORM\Column(length: 64)]
    public string $name = '';

    #[ORM\Column(length: 255)]
    public string $value = '';

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    public \DateTimeImmutable $updatedAt;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: true, onDelete: 'SET NULL')]
    public ?User $updatedBy = null;

    public function __construct()
    {
        $this->updatedAt = new \DateTimeImmutable('@0');
    }
}
