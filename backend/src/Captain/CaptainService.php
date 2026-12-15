<?php

declare(strict_types=1);

namespace App\Captain;

use App\Captain\Command\CreateCaptain;
use App\Captain\Command\SetGuide;
use App\Captain\Command\SetLook;
use App\Economy\CaptainCommandRunner;
use App\Economy\CaptainSeed;
use App\Economy\CommandKey;
use App\Economy\CommandOutcome;
use App\Entity\User;
use Psr\Clock\ClockInterface;

/**
 * Captain use cases for the API: bootstrap read, commission, look and guide.
 * Every write goes through CaptainCommandRunner, so it takes the captain row lock first.
 */
final class CaptainService
{
    /**
     * What the online game may offer through the captain API. Trade runs on the Mediterranean quay
     * markets (/api/v1/markets/{port}). Shipyard refits also require a confirmed visit.
     */
    public const FEATURES = [
        'trade' => true,
        'entrepot' => true,
        'shipyard' => true,
        'fishing' => true,
        'factionSignals' => true,
        'contracts' => false,
        'pve' => false,
        'piracy' => false,
    ];

    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainCommandRunner $runner,
        private readonly CaptainCatalog $catalog,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * The one call the game makes at start. Read-only: never creates or changes a row.
     *
     * @return array<string, mixed>
     */
    public function bootstrap(User $user, ?int $knownRevision): array
    {
        $userId = self::id($user);
        $serverTimeMs = (int) $this->clock->now()->format('Uv');
        if (null !== $knownRevision && $knownRevision === $this->store->revision($userId)) {
            return ['serverTimeMs' => $serverTimeMs, 'unchanged' => true, 'revision' => $knownRevision];
        }
        $state = $this->store->snapshot($userId);

        return [
            'serverTimeMs' => $serverTimeMs,
            'user' => ['id' => $userId, 'displayName' => $user->getDisplayName(), 'admin' => $user->isAdmin()],
            'rulesVersion' => $this->catalog->rulesVersion(),
            'features' => self::FEATURES,
            'links' => ['account' => '/account', 'admin' => $user->isAdmin() ? '/admin' : null],
            'captain' => null === $state ? null : CaptainView::of($state, $this->catalog),
        ];
    }

    /**
     * Commissions the account's captain once. A second call returns the existing captain with
     * created=false, whatever look it sends.
     */
    public function create(User $user, mixed $look): CommandOutcome
    {
        $look = LookInput::parse($look, $this->catalog);
        $userId = self::id($user);
        $existing = null === $this->store->revision($userId) ? null : $this->store->snapshot($userId);
        if (null !== $existing) {
            return new CommandOutcome($existing);
        }

        return $this->runner->run(
            $userId,
            new CreateCaptain(),
            CommandKey::of(CreateCaptain::KEY, 'create', []),
            new CaptainSeed($look, $this->catalog->starterHull()),
        );
    }

    /** @return array<string, string|bool>|null */
    public function look(User $user, ?int $captainId): ?array
    {
        return $this->store->lookForUser(self::id($user), $captainId);
    }

    public function setLook(User $user, mixed $look, ?int $captainId = null): CommandOutcome
    {
        return $this->runner->run(self::id($user), new SetLook(LookInput::parse($look, $this->catalog)), captainId: $captainId);
    }

    public function setGuide(User $user, bool $enabled): CommandOutcome
    {
        return $this->runner->run(self::id($user), new SetGuide($enabled));
    }

    private static function id(User $user): int
    {
        return $user->getId() ?? throw new \LogicException('Only stored accounts have a captain.');
    }
}
