<?php
// Shared unsigned schedule hash for 64-bit PHP. Multiply in limbs to avoid float promotion.
declare(strict_types=1);

function multiplyWord(int $a, int $b): int
{
    $cross = ($a >> 16) * ($b & 65535) + ($a & 65535) * ($b >> 16);
    return (($a & 65535) * ($b & 65535) + (($cross & 65535) << 16)) & 0xffffffff;
}

function scheduleWord(string $key): int
{
    $word = 2166136261;
    foreach (str_split($key) as $ch) {
        $word = multiplyWord($word ^ ord($ch), 16777619);
    }
    $word = multiplyWord($word ^ ($word >> 16), 0x85ebca6b);
    $word = multiplyWord($word ^ ($word >> 13), 0xc2b2ae35);
    return $word ^ ($word >> 16);
}
