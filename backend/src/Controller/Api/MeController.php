<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Account\AccountService;
use App\Account\SoundInput;
use App\Entity\User;
use App\Http\AccountView;
use App\Http\ApiError;
use App\Http\RateLimits;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_USER')]
final class MeController
{
    #[Route('/api/v1/me', name: 'api_me', methods: ['GET'])]
    public function __invoke(#[CurrentUser] User $user): JsonResponse
    {
        return new JsonResponse(['user' => AccountView::of($user)]);
    }

    #[Route('/api/v1/me/sound', name: 'api_me_sound', methods: ['PUT'])]
    public function sound(
        #[CurrentUser] User $user,
        #[MapRequestPayload] SoundInput $input,
        Request $request,
        AccountService $accounts,
        RateLimits $limits,
    ): Response {
        $limits->soundWrite($user->getId() ?? throw new \LogicException('Account required.'));
        if (6 !== \count($request->toArray())) {
            return ApiError::response('invalid_input', 'Send only the sound settings and their account and revision.', Response::HTTP_UNPROCESSABLE_ENTITY);
        }
        $accounts->saveSound($user, $input);

        return new Response(null, Response::HTTP_NO_CONTENT);
    }
}
