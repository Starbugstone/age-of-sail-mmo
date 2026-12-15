<?php

declare(strict_types=1);

namespace App\Http;

use App\Account\AccountException;
use App\Captain\CaptainRefusal;
use App\Economy\CommandAborted;
use App\Economy\InvalidInput;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;
use Symfony\Component\Validator\Exception\ValidationFailedException;

/**
 * Turns exceptions under /api/ into the JSON error body. Priority -64 runs after the kernel
 * logs the exception (priority 0) and after the security layer (priority 1).
 */
final class ApiExceptionListener
{
    #[AsEventListener(priority: -64)]
    public function __invoke(ExceptionEvent $event): void
    {
        if (!ApiError::isApi($event->getRequest())) {
            return;
        }
        $e = $event->getThrowable();
        if ($e instanceof AccountException) {
            $event->setResponse(ApiError::response($e->errorCode, $e->getMessage(), Response::HTTP_CONFLICT));

            return;
        }
        if ($e instanceof CaptainRefusal) {
            $event->setResponse(ApiError::response($e->codeName, $e->getMessage(), Response::HTTP_CONFLICT));

            return;
        }
        if ($e instanceof InvalidInput) {
            $event->setResponse(ApiError::response('invalid_input', $e->getMessage(), Response::HTTP_UNPROCESSABLE_ENTITY, $e->fields));

            return;
        }
        if ($e instanceof CommandAborted) {
            $response = ApiError::response($e->errorCode, $e->getMessage(), $e->status);
            if (null !== $e->retryAfterSeconds) {
                $response->headers->set('Retry-After', (string) $e->retryAfterSeconds);
            }
            $event->setResponse($response);

            return;
        }
        $validation = $e instanceof HttpExceptionInterface ? $e->getPrevious() : $e;
        if ($validation instanceof ValidationFailedException) {
            $fields = [];
            foreach ($validation->getViolations() as $violation) {
                $fields[$violation->getPropertyPath() ?: 'body'] ??= (string) $violation->getMessage();
            }
            $event->setResponse(ApiError::response('invalid_input', 'Check the highlighted fields.', Response::HTTP_UNPROCESSABLE_ENTITY, $fields));

            return;
        }
        if ($e instanceof TooManyRequestsHttpException) {
            $response = ApiError::response('rate_limited', 'Too many requests. Try again later.', Response::HTTP_TOO_MANY_REQUESTS);
            $response->headers->add($e->getHeaders());
            $event->setResponse($response);

            return;
        }
        if ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();
            $event->setResponse(ApiError::response(
                Response::HTTP_NOT_FOUND === $status ? 'not_found' : 'http_error',
                $status >= 500 ? 'Server error.' : (Response::$statusTexts[$status] ?? 'Error'),
                $status,
            ));

            return;
        }
        // Unexpected errors keep Symfony's handling (logged); only the body becomes JSON.
        $event->setResponse(ApiError::response('server_error', 'Server error.', Response::HTTP_INTERNAL_SERVER_ERROR));
    }
}
