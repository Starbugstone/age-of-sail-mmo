<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * An `ETag` on every JSON read and an empty 304 when the tab already holds that answer
 * (docs/api.md#unchanged-answers). The tag is a digest of the finished answer, so it is compared
 * after every session, captain and rate check has run, and it can only match an answer the caller
 * was about to receive anyway. The answer stays no-store: the game keeps it in the tab's memory.
 *
 * The server time is left out of the digest wherever it appears, or no answer would ever repeat;
 * a 304 carries the new one in X-Server-Time.
 */
final class AnswerTag
{
    public const TIME = 'X-Server-Time';

    #[AsEventListener(event: KernelEvents::RESPONSE)]
    public function __invoke(ResponseEvent $event): void
    {
        $request = $event->getRequest();
        $response = $event->getResponse();
        if (!$event->isMainRequest() || !$request->isMethod('GET') || !$response instanceof JsonResponse || 200 !== $response->getStatusCode() || !ApiError::isApi($request)) {
            return;
        }
        $body = (string) $response->getContent();
        $now = 1 === preg_match('/"serverTimeMs":([0-9]{13})\b/', $body, $found) ? $found[1] : null;
        $tag = rtrim(strtr(base64_encode(hash('xxh128', null === $now ? $body : str_replace($now, 'now', $body), true)), '+/', '-_'), '=');
        $response->headers->set('ETag', '"'.$tag.'"');
        if (null !== $now) {
            $response->headers->set(self::TIME, $now);
        }
        // Apache's compression adds "-gzip" or "-br" inside the quotes and may weaken the tag.
        if (1 === preg_match('/^(?:W\/)?"([\w-]{22})(?:-gzip|-br)?"$/D', (string) $request->headers->get('If-None-Match'), $held) && $held[1] === $tag) {
            $response->setNotModified();
        }
    }
}
