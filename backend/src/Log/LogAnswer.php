<?php

declare(strict_types=1);

namespace App\Log;

use App\Calling\CallingNews;
use App\Company\CompanyNews;
use App\Crisis\CrisisNews;
use App\Story\StoryStore;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpKernel\Event\ResponseEvent;

/**
 * Adds `log`, `story`, `company`, `calling` and `crisis` to the answer of the action that changed the captain's
 * log, stories, officers or commission or the state of a town in trouble, so the page never has to ask for them
 * (docs/api.md#captains-log, docs/api.md#stories, docs/api.md#commissions, docs/api.md#town-crises).
 *
 * It runs before AnswerTag, whose digest must cover the finished answer: news added after it would
 * be lost behind a 304.
 */
#[AsEventListener(priority: 10)]
final class LogAnswer
{
    public function __construct(private readonly Logbook $log, private readonly StoryStore $stories, private readonly CompanyNews $company, private readonly CallingNews $calling, private readonly CrisisNews $crisis)
    {
    }

    public function __invoke(ResponseEvent $event): void
    {
        $news = array_filter(['log' => $this->log->news(), 'story' => $this->stories->news(), 'company' => $this->company->news(), 'calling' => $this->calling->news(), 'crisis' => $this->crisis->news()]);
        $response = $event->getResponse();
        if ([] === $news || !$response instanceof JsonResponse || !$response->isSuccessful()) {
            return;
        }
        $answer = (string) $response->getContent();
        // Every action answers with an object. Its text is extended as it is, not decoded again.
        if (str_starts_with($answer, '{"')) {
            $response->setContent(substr($answer, 0, -1).','.substr(json_encode($news, \JSON_THROW_ON_ERROR), 1));
        }
    }
}
