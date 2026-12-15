<?php

declare(strict_types=1);

namespace App\Captain;

use App\Economy\InvalidInput;

/**
 * Validates a captain look against shared/data/captain/wardrobe.json: every palette slot names
 * one of its keys, every toggle is a JSON boolean, and nothing else is accepted.
 */
final class LookInput
{
    private function __construct()
    {
    }

    /**
     * @return array<string, string|bool> the look in wardrobe order
     *
     * @throws InvalidInput
     */
    public static function parse(mixed $value, CaptainCatalog $catalog): array
    {
        if (!\is_array($value) || array_is_list($value) && [] !== $value) {
            throw InvalidInput::field('look', 'Send the look as an object.');
        }
        $palette = $catalog->palette();
        $toggles = $catalog->lookToggles();
        $errors = [];
        $look = [];
        foreach ($palette as $slot => $keys) {
            $choice = $value[$slot] ?? null;
            if (\is_string($choice) && \in_array($choice, $keys, true)) {
                $look[$slot] = $choice;
            } else {
                $errors['look.'.$slot] = 'Choose one of: '.implode(', ', $keys).'.';
            }
        }
        foreach ($toggles as $toggle) {
            // Version 1 outfits and open game tabs predate the second figure.
            if ('female' === $toggle && !\array_key_exists($toggle, $value)) {
                continue;
            }
            $choice = $value[$toggle] ?? null;
            if (\is_bool($choice)) {
                $look[$toggle] = $choice;
            } else {
                $errors['look.'.$toggle] = 'Send true or false.';
            }
        }
        foreach (array_keys($value) as $key) {
            if (!isset($palette[$key]) && !\in_array($key, $toggles, true)) {
                $errors['look.'.substr((string) $key, 0, 32)] = 'Unknown field.';
            }
        }
        if ([] !== $errors) {
            throw new InvalidInput(\array_slice($errors, 0, 12, true));
        }

        return $look;
    }
}
