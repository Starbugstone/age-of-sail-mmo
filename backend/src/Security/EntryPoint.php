<?php

declare(strict_types=1);

namespace App\Security;

use App\Http\ApiError;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Http\EntryPoint\AuthenticationEntryPointInterface;

/** API requests get a JSON 401; pages redirect to the sign-in form. */
final class EntryPoint implements AuthenticationEntryPointInterface
{
    public function __construct(private readonly UrlGeneratorInterface $urls)
    {
    }

    public function start(Request $request, ?AuthenticationException $authException = null): Response
    {
        if (ApiError::isApi($request)) {
            return ApiError::response('unauthenticated', 'Sign in first.', Response::HTTP_UNAUTHORIZED);
        }

        return new RedirectResponse($this->urls->generate('app_login'));
    }
}
