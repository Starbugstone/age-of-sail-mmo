<?php

declare(strict_types=1);

namespace App\Security;

use App\Http\ApiError;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Core\Exception\AccessDeniedException;
use Symfony\Component\Security\Http\Authorization\AccessDeniedHandlerInterface;

final class AccessDeniedHandler implements AccessDeniedHandlerInterface
{
    public function handle(Request $request, AccessDeniedException $accessDeniedException): ?Response
    {
        if (ApiError::isApi($request)) {
            return ApiError::response('forbidden', 'You do not have access to this resource.', Response::HTTP_FORBIDDEN);
        }

        // Let the default error page render a 403.
        return null;
    }
}
