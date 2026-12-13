<?php

declare(strict_types=1);

namespace App\Guest;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Security\Http\Event\LoginSuccessEvent;
use Symfony\Component\Security\Http\Event\LogoutEvent;

/**
 * Signing in or out ends the guest identity (docs/movement-sync.md#guests). Symfony migrates the
 * session on sign-in and keeps its attributes, so the guest attribute is removed here and the
 * guest ship leaves the sea at once.
 */
final class GuestSessionSubscriber
{
    public function __construct(private readonly GuestSession $guests)
    {
    }

    #[AsEventListener]
    public function onLoginSuccess(LoginSuccessEvent $event): void
    {
        $request = $event->getRequest();
        if ($request->hasSession()) {
            $this->guests->end($request->getSession());
        }
    }

    #[AsEventListener(priority: 10)]
    public function onLogout(LogoutEvent $event): void
    {
        $request = $event->getRequest();
        if ($request->hasSession()) {
            $this->guests->end($request->getSession());
        }
    }
}
