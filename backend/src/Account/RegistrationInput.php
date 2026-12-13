<?php

declare(strict_types=1);

namespace App\Account;

use Symfony\Component\Validator\Constraints as Assert;

/** Sign-up data from the browser form or the JSON API. Validated before Registration runs. */
final class RegistrationInput
{
    public function __construct(
        #[Assert\NotBlank(normalizer: 'trim')]
        #[Assert\Email(mode: Assert\Email::VALIDATION_MODE_STRICT, normalizer: 'trim')]
        #[Assert\Length(max: 180)]
        public string $email = '',
        #[Assert\NotBlank]
        #[Assert\Length(min: 3, max: 24)]
        #[Assert\Regex(
            pattern: "/^[\\p{L}\\p{N}][\\p{L}\\p{N} '\\-]*[\\p{L}\\p{N}]$/u",
            message: 'Use letters, numbers, spaces, apostrophes and hyphens. Start and end with a letter or number.',
        )]
        public string $displayName = '',
        #[Assert\NotBlank]
        #[Assert\Length(min: 10, max: 4096)]
        public string $password = '',
    ) {
    }
}
