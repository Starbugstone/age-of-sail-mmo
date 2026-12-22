<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Economy\InvalidInput;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\JsonBody;
use App\Http\RateLimits;
use App\Log\Logbook;
use Doctrine\DBAL\Exception\RetryableException;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** The tab captain's log (docs/api.md#captains-log). The body never says what was done or seen. */
#[IsGranted('ROLE_USER')]
final class CaptainLogController
{
    private const MOST_ENTRIES = 5000;

    public function __construct(private readonly Logbook $log, private readonly CaptainStore $captains, private readonly CaptainPin $pin, private readonly RateLimits $limits)
    {
    }

    #[Route('/api/v1/captain/log', name: 'api_captain_log', methods: ['POST'])]
    public function update(#[CurrentUser] User $user, Request $request): JsonResponse
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts keep a log.');
        $this->limits->captainLog($userId);
        try {
            $known = JsonBody::object($request, ['known'])['known'] ?? null;
        } catch (InvalidInput) {
            $known = null;
        }
        if (!\is_int($known) || $known < 0 || $known > self::MOST_ENTRIES) {
            return ApiError::response('invalid_input', 'Check the highlighted fields.', 422, ['known' => 'Send the number of entries you have.']);
        }
        try {
            $captainId = $this->pin->fromRequest($request, $userId) ?? $this->captains->activeId($userId);
            if (null === $captainId) {
                return ApiError::response('no_captain', 'Commission a captain first.', 409);
            }
            $page = $this->log->update($captainId, $known);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        } catch (RetryableException) {
            return ApiError::response('busy', 'The log is being written. Try again.', 503);
        }

        return new JsonResponse([...$page, 'counters' => (object) $page['counters']], headers: ['Cache-Control' => 'private, no-store']);
    }
}
