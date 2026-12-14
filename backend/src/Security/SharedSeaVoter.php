<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\User;
use App\Guest\GuestSession;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Authorization\AccessDecisionManagerInterface;
use Symfony\Component\Security\Core\Authorization\Voter\Voter;

/**
 * SHARED_SEA: the movement routes (security.yaml access_control). Granted to a signed-in
 * account (ROLE_USER), or to a session that holds a guest identity started by
 * POST /api/v1/auth/guest. Anyone else gets the usual 401 unauthenticated. Whether guest play
 * is still open is the movement service's answer (403 guest_play_closed), not this voter's.
 *
 * @extends Voter<string, mixed>
 */
final class SharedSeaVoter extends Voter
{
    public const ATTRIBUTE = 'SHARED_SEA';

    public function __construct(
        private readonly AccessDecisionManagerInterface $decisions,
        private readonly GuestSession $guests,
    ) {
    }

    protected function supports(string $attribute, mixed $subject): bool
    {
        return self::ATTRIBUTE === $attribute;
    }

    protected function voteOnAttribute(string $attribute, mixed $subject, TokenInterface $token): bool
    {
        if ($token->getUser() instanceof User) {
            return $this->decisions->decide($token, ['ROLE_USER']);
        }

        return $subject instanceof Request && null !== $this->guests->current($subject);
    }
}
