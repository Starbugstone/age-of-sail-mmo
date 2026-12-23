<?php

declare(strict_types=1);

namespace App\Log;

use App\Company\CompanyNews;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Event\ResponseEvent;

/**
 * Adds `log` and `company` to the answer of the action that changed the captain's log or officers,
 * so the page never has to ask for them (docs/api.md#captains-log).
 */
#[AsEventListener]
final class LogAnswer
{
    public function __construct(private readonly Logbook $log, private readonly CompanyNews $company)
    {
    }

    public function __invoke(ResponseEvent $event): void
    {
        $log = $this->log->news();
        $company = $this->company->news();
        $news = (null === $log ? '' : ',"log":'.json_encode($log, \JSON_THROW_ON_ERROR)).(null === $company ? '' : ',"company":'.json_encode($company, \JSON_THROW_ON_ERROR));
        $response = $event->getResponse();
        if ('' === $news || !$response instanceof JsonResponse || !$response->isSuccessful()) {
            return;
        }
        $answer = (string) $response->getContent();
        // Every action answers with an object. Its text is extended as it is, not decoded again.
        if (str_starts_with($answer, '{"')) {
            $response->setContent(substr($answer, 0, -1).$news.'}');
        }
    }
}
