<?php

declare(strict_types=1);

namespace App\Account;

use Symfony\Component\Validator\Constraints as Assert;

/** A new password with the token from a reset email. */
final class PasswordInput
{
    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Length(max: 128)]
        public string $token = '',
        #[Assert\NotBlank]
        #[Assert\Length(min: 10, max: 4096)]
        public string $password = '',
    ) {
    }
}
