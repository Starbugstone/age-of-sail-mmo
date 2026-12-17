<?php

declare(strict_types=1);

namespace App\Controller\Admin;

use App\Entity\User;
use App\Settings\GameSettings;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/admin/settings')]
final class SettingsController extends AbstractController
{
    public const CSRF_ID = 'admin-settings';

    #[Route('', name: 'admin_settings', methods: ['GET'])]
    public function index(GameSettings $settings): Response
    {
        return $this->render('admin/settings.html.twig', [
            'market_fog' => $settings->marketFog(),
            'guest_play' => $settings->guestPlay(),
            'captain_limit' => $settings->captainLimitSetting(),
            'captain_limit_max' => GameSettings::CAPTAIN_LIMIT_MAX,
            'captain_limit_default' => GameSettings::CAPTAIN_LIMIT_DEFAULT,
        ]);
    }

    #[Route('/captain-limit', name: 'admin_settings_captain_limit', methods: ['POST'])]
    public function captainLimit(Request $request, #[CurrentUser] User $admin, GameSettings $settings): Response
    {
        $payload = $request->getPayload();
        if (!$this->isCsrfTokenValid(self::CSRF_ID, $payload->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        $value = trim($payload->getString('captain_limit'));
        if (1 !== preg_match('/^[0-9]{1,3}$/D', $value) || (int) $value < 1 || (int) $value > GameSettings::CAPTAIN_LIMIT_MAX) {
            $this->addFlash('error', \sprintf('Enter a captain limit from 1 to %d.', GameSettings::CAPTAIN_LIMIT_MAX));

            return $this->redirectToRoute('admin_settings');
        }
        $limit = (int) $value;
        $this->addFlash('success', $settings->setCaptainLimit($limit, $admin)
            ? \sprintf('Players may now have %d captain%s, unless they have their own limit.', $limit, 1 === $limit ? '' : 's')
            : 'The captain limit was already '.$limit.'.');

        return $this->redirectToRoute('admin_settings');
    }

    #[Route('/market-fog', name: 'admin_settings_market_fog', methods: ['POST'])]
    public function marketFog(Request $request, #[CurrentUser] User $admin, GameSettings $settings): Response
    {
        $payload = $request->getPayload();
        if (!$this->isCsrfTokenValid(self::CSRF_ID, $payload->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        $on = match ($payload->getString('market_fog')) {
            'on' => true,
            'off' => false,
            default => throw new BadRequestHttpException('Choose On or Off.'),
        };
        $settings->setMarketFog($on, $admin);

        return $this->redirectToRoute('admin_settings');
    }

    #[Route('/guest-play', name: 'admin_settings_guest_play', methods: ['POST'])]
    public function guestPlay(Request $request, #[CurrentUser] User $admin, GameSettings $settings): Response
    {
        $payload = $request->getPayload();
        if (!$this->isCsrfTokenValid(self::CSRF_ID, $payload->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token.');
        }
        $on = match ($payload->getString('guest_play')) {
            'on' => true,
            'off' => false,
            default => throw new BadRequestHttpException('Choose On or Off.'),
        };
        $changed = $settings->setGuestPlay($on, $admin);
        $this->addFlash('success', match (true) {
            !$changed => $on ? 'Guest play was already on.' : 'Guest play was already off.',
            $on => 'Guest play is on. Visitors without an account can play as guests.',
            default => 'Guest play is off. Visitors must sign in to play.',
        });

        return $this->redirectToRoute('admin_settings');
    }
}
