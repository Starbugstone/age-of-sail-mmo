<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Account\AccountException;
use App\Account\AdminActions;
use App\Entity\User;
use App\Presence\PresenceService;
use App\Presence\PresenceStore;
use App\Repository\AuditEventRepository;
use App\Repository\UserRepository;
use Psr\Clock\ClockInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Requirement\Requirement;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/users')]
final class UserController extends AbstractController
{
    private const PAGE = 50;
    private const ACTIONS = ['suspend', 'unsuspend', 'grant-admin', 'revoke-admin', 'force-logout', 'verify-email', 'send-reset', 'delete'];

    #[Route('', name: 'admin_users', methods: ['GET'])]
    public function index(Request $request, UserRepository $users): Response
    {
        $query = mb_substr($request->query->getString('q'), 0, 100);
        $filter = $request->query->getString('filter', UserRepository::FILTER_ALL);
        if (!\in_array($filter, UserRepository::FILTERS, true)) {
            $filter = UserRepository::FILTER_ALL;
        }
        $before = $request->query->getInt('before') ?: null;
        $page = $users->search($query, $filter, $before, self::PAGE + 1);
        $next = \count($page) > self::PAGE ? $page[self::PAGE - 1]->getId() : null;

        return $this->render('admin/users.html.twig', [
            'users' => \array_slice($page, 0, self::PAGE),
            'q' => $query,
            'filter' => $filter,
            'filters' => UserRepository::FILTERS,
            'next_before' => $next,
            'paged' => null !== $before,
        ]);
    }

    #[Route('/{id}', name: 'admin_user', requirements: ['id' => Requirement::DIGITS], methods: ['GET'])]
    public function show(User $user, AuditEventRepository $events, PresenceStore $presence, ClockInterface $clock): Response
    {
        $now = PresenceService::ms($clock->now());

        return $this->render('admin/user.html.twig', [
            'user' => $user,
            'events' => $events->search(null, $user, null, 50),
            'presence' => $presence->find((int) $user->getId(), $now),
            'now_ms' => $now,
        ]);
    }

    #[Route('/{id}/{action}', name: 'admin_user_action', requirements: ['id' => Requirement::DIGITS, 'action' => '[a-z-]+'], methods: ['POST'])]
    public function action(User $user, string $action, Request $request, #[CurrentUser] User $admin, AdminActions $actions): Response
    {
        if (!\in_array($action, self::ACTIONS, true)) {
            throw $this->createNotFoundException();
        }
        if (!$this->isCsrfTokenValid('admin-user-'.$user->getId(), $request->getPayload()->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        $payload = $request->getPayload();
        try {
            match ($action) {
                'suspend' => $actions->suspend($admin, $user, $payload->getString('reason')),
                'unsuspend' => $actions->unsuspend($admin, $user),
                'grant-admin' => $actions->setAdmin($admin, $user, true),
                'revoke-admin' => $actions->setAdmin($admin, $user, false),
                'force-logout' => $actions->forceLogout($admin, $user),
                'verify-email' => $actions->markEmailVerified($admin, $user),
                'send-reset' => $actions->sendPasswordReset($admin, $user),
                'delete' => $actions->delete($admin, $user, $payload->getString('confirm_email')),
            };
        } catch (AccountException $e) {
            $this->addFlash('error', $e->getMessage());

            return $this->redirectToRoute('admin_user', ['id' => $user->getId()]);
        }
        if ('delete' === $action) {
            $this->addFlash('success', 'Account deleted.');

            return $this->redirectToRoute('admin_users');
        }
        $this->addFlash('success', match ($action) {
            'suspend' => 'Account suspended and signed out.',
            'unsuspend' => 'Suspension lifted.',
            'grant-admin' => 'Administrator role granted.',
            'revoke-admin' => 'Administrator role removed.',
            'force-logout' => 'All sessions of this account were ended.',
            'verify-email' => 'Email marked as confirmed.',
            default => 'Password reset email sent.',
        });

        return $this->redirectToRoute('admin_user', ['id' => $user->getId()]);
    }
}
