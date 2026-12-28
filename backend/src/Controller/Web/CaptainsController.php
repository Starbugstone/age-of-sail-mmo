<?php

declare(strict_types=1);

namespace App\Controller\Web;

use App\Captain\CaptainQuery;
use App\Captain\CaptainRefusal;
use App\Captain\CaptainRoster;
use App\Economy\CommandInput;
use App\Economy\FleetBank;
use App\Entity\User;
use App\Http\RateLimits;
use App\World\WorldMap;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Requirement\Requirement;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * The player's captains page (docs/captains.md): a chart of where each captain's ship is, links
 * that open the game for one captain (one captain per tab, docs/captains.md#tabs), the default
 * captain for a plain start of the game, and commissioning another captain from a home port. Under
 * /account so the game's dev proxy and the host's rewrite both send it to Symfony.
 */
#[IsGranted('ROLE_USER')]
#[Route('/account/captains')]
final class CaptainsController extends AbstractController
{
    private const CSRF_ID = 'captains';

    public function __construct(private readonly CaptainRoster $roster, private readonly CaptainQuery $query, private readonly FleetBank $bank)
    {
    }

    #[Route('', name: 'app_captains', methods: ['GET'])]
    public function index(#[CurrentUser] User $user, Request $request): Response
    {
        return $this->page($user, ['name' => '', 'homePort' => '', 'figure' => 'male'], [], $request->query->getBoolean('first'));
    }

    #[Route('', name: 'app_captains_commission', methods: ['POST'])]
    public function commission(#[CurrentUser] User $user, Request $request): Response
    {
        $this->requireCsrf($request);
        $payload = $request->getPayload();
        $input = [
            'name' => mb_substr($payload->getString('name'), 0, 64),
            'homePort' => mb_substr($payload->getString('homePort'), 0, 32),
            'figure' => mb_substr($payload->getString('figure', 'male'), 0, 16),
        ];
        try {
            $this->roster->commission($user, $input['name'], $input['homePort'], $input['figure'], CommandInput::commandKey($payload->getString('commandId')), $payload->getInt('expectedCost', -1));
        } catch (CaptainRefusal $e) {
            $field = match ($e->codeName) {
                'invalid_home_port' => 'homePort',
                'invalid_figure' => 'figure',
                'bank_short', 'price_changed', 'captain_limit' => 'form',
                default => 'name',
            };

            return $this->page($user, $input, [$field => $e->getMessage()], false, Response::HTTP_UNPROCESSABLE_ENTITY);
        }
        $this->addFlash('success', \sprintf('Captain %s is commissioned and is now your default captain.', trim($input['name'])));

        return $this->redirectToRoute('app_captains', status: Response::HTTP_SEE_OTHER);
    }

    /**
     * Makes a captain the account's default: the one a plain start of the game sails. Tabs already
     * sailing another captain keep it. Then opens the game for that captain, or comes back here.
     */
    #[Route('/{id}/sail', name: 'app_captains_sail', requirements: ['id' => Requirement::DIGITS], methods: ['POST'])]
    public function sail(#[CurrentUser] User $user, Request $request, int $id): Response
    {
        $this->requireCsrf($request);
        if (!$this->roster->activate($user, $id)) {
            throw $this->createNotFoundException('No such captain on this account.');
        }
        if ('stay' === $request->getPayload()->getString('then')) {
            $this->addFlash('success', 'Default captain changed. Game tabs already open keep the captain they sail.');

            return $this->redirectToRoute('app_captains', status: Response::HTTP_SEE_OTHER);
        }

        return $this->redirect('/?captain='.$id, Response::HTTP_SEE_OTHER);
    }

    /**
     * Everything about one of the account's captains (docs/captains.md#captain-details). The
     * account and captain pages open it in a dialog: a request with X-Requested-With gets the
     * dialog's contents, any other request a full page. Read-only: it changes neither the
     * default captain nor the ship. A captain of another account is 404.
     */
    #[Route('/{id}', name: 'app_captains_show', requirements: ['id' => Requirement::DIGITS], methods: ['GET'])]
    public function show(#[CurrentUser] User $user, Request $request, int $id, RateLimits $limits): Response
    {
        $partial = $request->isXmlHttpRequest();
        $headers = ['Cache-Control' => 'private, no-store', 'Vary' => 'X-Requested-With'];
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        try {
            $limits->captainRead($userId);
        } catch (TooManyRequestsHttpException $e) {
            return $this->render($partial ? 'captains/_detail_error.html.twig' : 'captains/show.html.twig', ['captain' => null, 'error' => 'Too many requests. Wait a few seconds and try again.'], new Response(status: Response::HTTP_TOO_MANY_REQUESTS, headers: $headers + $e->getHeaders()));
        }
        $captain = $this->roster->detail($user, $id);
        if (null === $captain) {
            throw $this->createNotFoundException('No such captain on this account.');
        }

        return $this->render($partial ? 'captains/_detail.html.twig' : 'captains/show.html.twig', [
            'captain' => $captain,
            'sheet' => $this->query->forCaptain($userId, $id),
            'appearance' => $this->query->appearance($captain['look']),
            'standing' => $this->query->standing($userId),
        ], new Response(headers: $headers));
    }

    /** Coastlines and home ports for the page's chart; changes only with a deployment. */
    #[Route('/chart.json', name: 'app_captains_chart', methods: ['GET'])]
    public function chart(WorldMap $world, Request $request): Response
    {
        $region = $world->region();
        $ports = array_values(array_map(
            static fn (array $s): array => ['id' => $s['id'], 'name' => $s['name'], 'x' => (int) round($s['harbour']['x']), 'z' => (int) round($s['harbour']['z'])],
            array_filter($region['settlements'], static fn (array $s): bool => CaptainRoster::HOME_PORT_RANK === $s['rank']),
        ));
        $response = new JsonResponse(['bounds' => $region['bounds'], 'coastlines' => $world->chart()['coastlines'], 'ports' => $ports]);
        $response->setEtag(md5((string) $response->getContent()));
        $response->setPrivate();
        $response->isNotModified($request);

        return $response;
    }

    /**
     * @param array{name: string, homePort: string, figure: string} $input
     * @param array<string, string>                                 $errors
     */
    private function page(User $user, array $input, array $errors, bool $first, int $status = Response::HTTP_OK): Response
    {
        $overview = $this->roster->overview($user);
        $ships = [];
        foreach ($overview['captains'] as $c) {
            if (null !== $c['position']) {
                $ships[] = [
                    'id' => $c['id'], 'name' => $c['name'], 'active' => $c['active'],
                    'x' => round($c['position']['x']), 'z' => round($c['position']['z']),
                    'h' => round($c['position']['h'], 3), 'where' => $c['where'],
                    'details' => $this->generateUrl('app_captains_show', ['id' => $c['id']]),
                ];
            }
        }

        return $this->render('captains/index.html.twig', [
            'user' => $user,
            'overview' => $overview,
            'standing' => $this->query->standing((int) $user->getId()),
            'commandId' => bin2hex(random_bytes(16)),
            'balance' => $this->bank->balance((int) $user->getId()),
            'startingPurse' => $this->roster->startingPurse(),
            'commissionCost' => $this->bank->costFor($overview['count']),
            'ships' => $ships,
            'home_ports' => $this->roster->homePorts(),
            'input' => $input,
            'errors' => $errors,
            'first' => $first || 0 === $overview['count'],
        ], new Response(status: $status));
    }

    private function requireCsrf(Request $request): void
    {
        if (!$this->isCsrfTokenValid(self::CSRF_ID, $request->getPayload()->getString('_token'))) {
            throw $this->createAccessDeniedException('Invalid form token. Reload the page and try again.');
        }
    }
}
