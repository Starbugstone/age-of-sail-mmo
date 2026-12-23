<?php

declare(strict_types=1);

namespace App\Log;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Event\ResponseEvent;

/**
 * Adds `log` to the answer of the action that changed the captain's log, so the page never has to
 * ask for it (docs/api.md#captains-log).
 */
#[AsEventListener]
final class LogAnswer
{
    public function __construct(private readonly Logbook $log)
    {
    }

    public function __invoke(ResponseEvent $event): void
    {
        $news = $this->log->news();
        $response = $event->getResponse();
        if (null === $news || !$response instanceof JsonResponse || !$response->isSuccessful()) {
            return;
        }
        $answer = (string) $response->getContent();
        // Every action answers with an object. Its text is extended as it is, not decoded again.
        if (str_starts_with($answer, '{"')) {
            $response->setContent(substr($answer, 0, -1).',"log":'.json_encode($news, \JSON_THROW_ON_ERROR).'}');
        }
    }
}
