<?php

declare(strict_types=1);

namespace App\Movement;

use App\Http\ApiError;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\Validator\Exception\ValidationFailedException;

/**
 * Movement bodies that fail validation answer `validation_failed` (docs/movement-sync.md#api)
 * instead of the generic `invalid_input`. Runs just before App\Http\ApiExceptionListener (-64).
 */
final class ValidationErrorListener
{
    #[AsEventListener(priority: -63)]
    public function __invoke(ExceptionEvent $event): void
    {
        if (!str_starts_with($event->getRequest()->getPathInfo(), '/api/v1/movement/')) {
            return;
        }
        $e = $event->getThrowable();
        $validation = $e instanceof HttpExceptionInterface ? $e->getPrevious() : $e;
        if (!$validation instanceof ValidationFailedException) {
            return;
        }
        $fields = [];
        foreach ($validation->getViolations() as $violation) {
            $fields[$violation->getPropertyPath() ?: 'body'] ??= (string) $violation->getMessage();
        }
        $event->setResponse(ApiError::response('validation_failed', 'Check the highlighted fields.', Response::HTTP_UNPROCESSABLE_ENTITY, $fields));
    }
}
