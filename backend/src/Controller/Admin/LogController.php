<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Audit\AuditType;
use App\Repository\AuditEventRepository;
use App\Repository\UserRepository;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
final class LogController extends AbstractController
{
    private const PAGE = 100;

    #[Route('/admin/logs', name: 'admin_logs', methods: ['GET'])]
    public function __invoke(Request $request, AuditEventRepository $events, UserRepository $users): Response
    {
        $group = $request->query->getString('group');
        if (!\in_array($group, AuditType::GROUPS, true)) {
            $group = '';
        }
        $userId = $request->query->getInt('user') ?: null;
        $user = null === $userId ? null : $users->find($userId);
        $before = $request->query->getInt('before') ?: null;

        $page = $events->search('' === $group ? null : $group.'.', $user, $before, self::PAGE + 1);
        $next = \count($page) > self::PAGE ? $page[self::PAGE - 1]->getId() : null;

        return $this->render('admin/logs.html.twig', [
            'events' => \array_slice($page, 0, self::PAGE),
            'group' => $group,
            'groups' => AuditType::GROUPS,
            'filter_user' => $user,
            'next_before' => $next,
            'paged' => null !== $before,
        ]);
    }
}
