<?php

declare(strict_types=1);

namespace App\Controller\Web;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Authentication\AuthenticationUtils;

final class SecurityController extends AbstractController
{
    #[Route('/login', name: 'app_login', methods: ['GET', 'POST'])]
    public function login(AuthenticationUtils $auth): Response
    {
        if (null !== $this->getUser()) {
            return $this->redirectToRoute('app_account');
        }
        $error = $auth->getLastAuthenticationError();

        return $this->render('account/login.html.twig', [
            'last_email' => $auth->getLastUsername(),
            'error' => $error?->getMessageKey(),
            'error_data' => $error?->getMessageData() ?? [],
        ]);
    }

    /** The firewall's logout listener answers this route. */
    #[Route('/logout', name: 'app_logout', methods: ['POST'])]
    public function logout(): never
    {
        throw new \LogicException('The firewall handles logout.');
    }
}
