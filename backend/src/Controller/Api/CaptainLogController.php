<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\RateLimits;
use App\Log\Logbook;
use App\Story\StoryBook;
use Doctrine\DBAL\Exception\RetryableException;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Attribute\MapQueryParameter;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** The tab captain's log, and the stories with it when asked, read once when the game opens (docs/api.md#captains-log). */
#[IsGranted('ROLE_USER')]
final class CaptainLogController
{
    public function __construct(private readonly Logbook $log, private readonly StoryBook $stories, private readonly CaptainStore $captains, private readonly CaptainPin $pin, private readonly RateLimits $limits)
    {
    }

    #[Route('/api/v1/captain/log', name: 'api_captain_log', methods: ['GET'])]
    public function read(#[CurrentUser] User $user, Request $request, #[MapQueryParameter(options: ['min_range' => 0])] ?int $version = null, #[MapQueryParameter(options: ['min_range' => -1])] ?int $story = null): JsonResponse
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts keep a log.');
        $this->limits->captainLog($userId);
        try {
            $captainId = $this->pin->fromRequest($request, $userId) ?? $this->captains->activeId($userId);
            if (null === $captainId) {
                return ApiError::response('no_captain', 'Commission a captain first.', 409);
            }
            if (null !== $story) {
                $this->stories->read($captainId, $story);
            }

            return new JsonResponse($this->log->read($captainId, $version), headers: ['Cache-Control' => 'private, no-store']);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        } catch (RetryableException) {
            return ApiError::response('busy', 'The log is being written. Try again.', 503);
        }
    }
}
