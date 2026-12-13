<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * CSRF defence for the cookie-authenticated JSON API. A state-changing API request must send
 * a JSON body (a cross-site HTML form cannot) and, when the browser says where it comes from,
 * come from this origin. The session cookie is also SameSite=Lax.
 */
final class ApiRequestGuard
{
    #[AsEventListener(event: KernelEvents::REQUEST, priority: 20)]
    public function __invoke(RequestEvent $event): void
    {
        $request = $event->getRequest();
        if (!$event->isMainRequest() || !ApiError::isApi($request) || $request->isMethodSafe()) {
            return;
        }
        if ('json' !== $request->getContentTypeFormat()) {
            $event->setResponse(ApiError::response('json_required', 'Send the request body as application/json.', Response::HTTP_UNSUPPORTED_MEDIA_TYPE));

            return;
        }
        $fetchSite = $request->headers->get('Sec-Fetch-Site');
        $origin = $request->headers->get('Origin');
        $crossSite = (null !== $fetchSite && !\in_array($fetchSite, ['same-origin', 'none'], true))
            || (null !== $origin && 'null' !== $origin && $origin !== $request->getSchemeAndHttpHost());
        if ($crossSite) {
            $event->setResponse(ApiError::response('cross_origin', 'Cross-origin requests are not accepted.', Response::HTTP_FORBIDDEN));
        }
    }
}
