<?php

declare(strict_types=1);

namespace App\Economy;

/** The request body failed validation; answered as 422 invalid_input with the field messages. */
final class InvalidInput extends \DomainException
{
    /** @param array<string, string> $fields field path => message */
    public function __construct(public readonly array $fields, string $message = 'Check the highlighted fields.')
    {
        parent::__construct($message);
    }

    public static function field(string $field, string $message): self
    {
        return new self([$field => $message]);
    }
}
