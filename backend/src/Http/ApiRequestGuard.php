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
 * come from this origin. "Origin: null" (sandboxed frames, some redirects) is not this origin.
 * The session cookie is also SameSite=Lax. Bodies above MAX_BODY_BYTES are refused before
 * anything reads them.
 */
final class ApiRequestGuard
{
    public const MAX_BODY_BYTES = 8192;

    #[AsEventListener(event: KernelEvents::REQUEST, priority: 20)]
    public function __invoke(RequestEvent $event): void
    {
        $request = $event->getRequest();
        if (!$event->isMainRequest() || !ApiError::isApi($request) || $request->isMethodSafe()) {
            return;
        }
        $declared = $request->headers->get('Content-Length');
        if ((null !== $declared && (int) $declared > self::MAX_BODY_BYTES) || \strlen($request->getContent()) > self::MAX_BODY_BYTES) {
            $event->setResponse(ApiError::response('payload_too_large', 'The request body is too large.', Response::HTTP_REQUEST_ENTITY_TOO_LARGE));

            return;
        }
        if ('json' !== $request->getContentTypeFormat()) {
            $event->setResponse(ApiError::response('json_required', 'Send the request body as application/json.', Response::HTTP_UNSUPPORTED_MEDIA_TYPE));

            return;
        }
        $fetchSite = $request->headers->get('Sec-Fetch-Site');
        $origin = $request->headers->get('Origin');
        $crossSite = (null !== $fetchSite && !\in_array($fetchSite, ['same-origin', 'none'], true))
            || (null !== $origin && $origin !== $request->getSchemeAndHttpHost());
        if ($crossSite) {
            $event->setResponse(ApiError::response('cross_origin', 'Cross-origin requests are not accepted.', Response::HTTP_FORBIDDEN));
        }
    }
}
