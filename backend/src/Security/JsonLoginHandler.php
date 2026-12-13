<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\User;
use App\Http\AccountView;
use App\Http\ApiError;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAccountStatusException;
use Symfony\Component\Security\Core\Exception\TooManyLoginAttemptsAuthenticationException;
use Symfony\Component\Security\Http\Authentication\AuthenticationFailureHandlerInterface;
use Symfony\Component\Security\Http\Authentication\AuthenticationSuccessHandlerInterface;

/** Responses of POST /api/v1/auth/login. */
final class JsonLoginHandler implements AuthenticationSuccessHandlerInterface, AuthenticationFailureHandlerInterface
{
    public function onAuthenticationSuccess(Request $request, TokenInterface $token): Response
    {
        $user = $token->getUser();
        if (!$user instanceof User) {
            return ApiError::response('unauthenticated', 'Sign in first.', Response::HTTP_UNAUTHORIZED);
        }

        return new JsonResponse(['user' => AccountView::of($user)]);
    }

    public function onAuthenticationFailure(Request $request, AuthenticationException $exception): Response
    {
        return match (true) {
            $exception instanceof TooManyLoginAttemptsAuthenticationException => ApiError::response('too_many_attempts', 'Too many sign-in attempts. Wait a minute and try again.', Response::HTTP_TOO_MANY_REQUESTS),
            $exception instanceof CustomUserMessageAccountStatusException && UserChecker::UNVERIFIED === $exception->getMessageKey() => ApiError::response('email_not_verified', UserChecker::UNVERIFIED, Response::HTTP_FORBIDDEN),
            $exception instanceof CustomUserMessageAccountStatusException && UserChecker::SUSPENDED === $exception->getMessageKey() => ApiError::response('account_suspended', UserChecker::SUSPENDED, Response::HTTP_FORBIDDEN),
            default => ApiError::response('invalid_credentials', 'The email or password is incorrect.', Response::HTTP_UNAUTHORIZED),
        };
    }
}
