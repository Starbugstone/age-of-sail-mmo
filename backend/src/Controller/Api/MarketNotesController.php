<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Economy\CommandInput;
use App\Entity\User;
use App\Http\ApiError;
use App\Http\CaptainPin;
use App\Http\RateLimits;
use App\Market\MarketNotes;
use App\Market\MarketRefusal;
use App\Market\PortNews;
use App\Market\Tavern;
use App\Movement\MovementException;
use App\Movement\MovementStore;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;

#[Route('/api/v1/market-notes')]
final class MarketNotesController
{
    public function __construct(
        private readonly MarketNotes $notes,
        private readonly CaptainStore $captains,
        private readonly CaptainPin $pin,
        private readonly RateLimits $limits,
    ) {
    }

    #[Route(methods: ['GET', 'POST'])]
    public function exchange(#[CurrentUser] User $user, Request $request, MovementStore $movement, Tavern $tavern, PortNews $news, \Psr\Clock\ClockInterface $clock): JsonResponse
    {
        $id = $user->getId() ?? throw new \LogicException('Account required.');
        $get = $request->isMethod('GET');
        $get ? $this->limits->captainRead($id) : $this->limits->captainWrite($id);
        try {
            $captain = $this->pin->fromRequest($request, $id) ?? $this->captains->activeId($id) ?? throw MovementException::of('not_joined');
            if ($get) {
                $now = (int) $clock->now()->format('Uv');
                $ship = $movement->findCaptains([$captain])[$captain] ?? null;
                // An outpost has no tavern, quay news or bulletin.
                $port = $ship && $ship['lease_until_ms'] > $now && !isset($ship['town_walk']['outpost']) ? ($ship['town_walk']['port'] ?? null) : null;
                $result = ['offers' => $this->notes->inbox($captain), 'rumours' => is_string($port) ? $tavern->hear($port, $id) : [],
                    'bulletin' => is_string($port) ? $news->issue($port, $id, $now) : null,
                    'reports' => is_string($port) ? $tavern->foodReports($port, $now) : [], 'serverTimeMs' => $now];
            } else {
                $data = $request->toArray();
                $commandId = CommandInput::commandKey($data['commandId'] ?? null);
                $epoch = $data['epoch'] ?? null;
                $seller = $data['seller'] ?? null;
                $offerId = $data['offerId'] ?? null;
                $recipient = $data['recipient'] ?? null;
                $port = $data['port'] ?? null;
                $priceMinor = $data['priceMinor'] ?? null;
                if (!$commandId || !is_int($epoch) || $epoch < 1 || $epoch > 4294967295) {
                    return ApiError::response('invalid_note', 'Check the command and helm.', 422);
                }
                if (4 === count($data) && is_int($seller) && $seller > 0 && $seller <= 4294967295 && is_string($offerId) && preg_match('/^[a-f0-9]{32}$/D', $offerId)) {
                    $order = compact('commandId', 'epoch', 'seller', 'offerId');
                } elseif (5 === count($data) && is_string($recipient) && mb_strlen($recipient) <= 24 && is_int($priceMinor) && is_string($port) && preg_match('/^(?:gn-[0-9]{1,10}|\*)$/D', $port)) {
                    $order = compact('commandId', 'epoch', 'recipient', 'port', 'priceMinor');
                } else {
                    return ApiError::response('invalid_note', 'Check the offer.', 422);
                }
                $result = $this->notes->send($id, $captain, $order);
            }

            return new JsonResponse($result, headers: ['Cache-Control' => 'private, no-store']);
        } catch (CaptainRefusal $e) {
            return ApiError::response($e->codeName, $e->getMessage(), 409);
        } catch (MovementException $e) {
            return ApiError::response($e->errorCode, $e->getMessage(), $e->status);
        } catch (MarketRefusal $e) {
            return ApiError::response($e->reason, $e->getMessage(), $e->getCode());
        }
    }
}
