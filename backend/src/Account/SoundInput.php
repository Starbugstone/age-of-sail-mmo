<?php

declare(strict_types=1);

namespace App\Account;

use Symfony\Component\Validator\Constraints as Assert;

final class SoundInput
{
    #[Assert\NotNull]
    #[Assert\Positive]
    public int $expectedUserId;

    #[Assert\NotNull]
    #[Assert\Range(min: 0, max: 4294967294)]
    public int $revision;

    #[Assert\NotNull]
    public bool $muted;

    #[Assert\NotNull]
    #[Assert\Range(min: 0, max: 100)]
    public int $volume;

    #[Assert\NotNull]
    #[Assert\Range(min: 0, max: 100)]
    public int $ambient;

    #[Assert\NotNull]
    #[Assert\Range(min: 0, max: 100)]
    public int $effects;
}
