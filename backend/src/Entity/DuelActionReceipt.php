<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(readOnly: true)]
#[ORM\UniqueConstraint(name: 'uniq_duel_order', columns: ['actor_id', 'command_id'])]
#[ORM\Index(name: 'idx_duel_receipt', columns: ['duel_id'])]
class DuelActionReceipt
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Duel $duel;

    #[ORM\Column(options: ['unsigned' => true])]
    private int $actorId = 0;

    #[ORM\Column(length: 64, options: ['charset' => 'ascii', 'collation' => 'ascii_bin'])]
    private string $commandId = '';

    #[ORM\Column(type: Types::BINARY, length: 32, options: ['fixed' => true])]
    private string $requestHash = '';

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $response = [];

    private function __construct(Duel $duel)
    {
        $this->duel = $duel;
    }
}
