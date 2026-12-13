<?php

declare(strict_types=1);

namespace App\Account;

use Symfony\Component\Validator\Constraints as Assert;

/** A signed-in player's current password and the new one. The new password follows PasswordInput. */
final class PasswordChangeInput
{
    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Length(max: 4096)]
        public string $currentPassword = '',
        #[Assert\NotBlank]
        #[Assert\Length(min: 10, max: 4096)]
        public string $password = '',
    ) {
    }
}
