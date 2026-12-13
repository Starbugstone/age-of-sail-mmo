<?php

declare(strict_types=1);

namespace App\Tests;

use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

final class Factory
{
    public const PASSWORD = 'correct horse battery';

    public static function user(ContainerInterface $c, string $name, bool $admin = false, bool $verified = true): User
    {
        $user = new User(strtolower(str_replace(' ', '.', $name)).'@example.test', $name, new \DateTimeImmutable('2026-12-01 10:00:00'));
        /** @var UserPasswordHasherInterface $hasher */
        $hasher = $c->get(UserPasswordHasherInterface::class);
        $user->setPassword($hasher->hashPassword($user, self::PASSWORD));
        if ($verified) {
            $user->markEmailVerified(new \DateTimeImmutable('2026-12-01 10:05:00'));
        }
        $user->setAdmin($admin);
        /** @var EntityManagerInterface $em */
        $em = $c->get(EntityManagerInterface::class);
        $em->persist($user);
        $em->flush();

        return $user;
    }
}
