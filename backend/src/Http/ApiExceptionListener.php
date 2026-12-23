<?php

declare(strict_types=1);

namespace App\Http;

use App\Account\AccountException;
use App\Captain\CaptainRefusal;
use App\Chart\ChartPinRefusal;
use App\Economy\CommandAborted;
use App\Economy\InvalidInput;
use App\Market\MarketRefusal;
use App\Movement\MovementException;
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
    /**
     * The game's own refusals are answers, not faults: they are given here, before the kernel would
     * log them as errors.
     */
    #[AsEventListener(priority: 32)]
    public function refuse(ExceptionEvent $event): void
    {
        $e = $event->getThrowable();
        $response = !ApiError::isApi($event->getRequest()) ? null : match (true) {
            $e instanceof CaptainRefusal => ApiError::response($e->codeName, $e->getMessage(), Response::HTTP_CONFLICT),
            $e instanceof ChartPinRefusal => ApiError::response($e->codeName, $e->getMessage(), Response::HTTP_CONFLICT),
            $e instanceof MarketRefusal => ApiError::response($e->reason, $e->getMessage(), $e->getCode(), extra: $e->extra),
            $e instanceof MovementException => ApiError::response($e->errorCode, $e->getMessage(), $e->status, $e->fields, $e->extra),
            default => null,
        };
        if (null === $response) {
            return;
        }
        if (Response::HTTP_SERVICE_UNAVAILABLE === $response->getStatusCode()) {
            $response->headers->set('Retry-After', '30');
        }
        $event->setResponse($response);
    }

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
