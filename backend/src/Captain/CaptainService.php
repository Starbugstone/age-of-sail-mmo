<?php

declare(strict_types=1);

namespace App\Captain;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Captain\Command\CreateCaptain;
use App\Captain\Command\Dock;
use App\Captain\Command\SetGuide;
use App\Captain\Command\SetLook;
use App\Captain\Command\Undock;
use App\Economy\CaptainCommandRunner;
use App\Economy\CaptainSeed;
use App\Economy\CommandKey;
use App\Economy\CommandOutcome;
use App\Entity\User;
use Psr\Clock\ClockInterface;

/**
 * Captain use cases for the API: bootstrap read, commission, look, guide and the interim berth.
 * Every write goes through CaptainCommandRunner, so it takes the captain row lock first.
 */
final class CaptainService
{
    /** What the online game may offer. Trade, entrepot and shipyard turn on with their endpoints. */
    public const FEATURES = [
        'trade' => false,
        'entrepot' => false,
        'shipyard' => false,
        'fishing' => false,
        'contracts' => false,
        'pve' => false,
        'piracy' => false,
    ];

    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainCommandRunner $runner,
        private readonly CaptainCatalog $catalog,
        private readonly AuditLog $audit,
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

    public function setLook(User $user, mixed $look): CommandOutcome
    {
        return $this->runner->run(self::id($user), new SetLook(LookInput::parse($look, $this->catalog)));
    }

    public function setGuide(User $user, bool $enabled): CommandOutcome
    {
        return $this->runner->run(self::id($user), new SetGuide($enabled));
    }

    public function dock(User $user, string $settlementId): CommandOutcome
    {
        $outcome = $this->runner->run(self::id($user), new Dock($settlementId));
        if ('passage_too_short' === $outcome->rejection?->code && 1 === $this->store->recordRejectedDock(self::id($user))) {
            // One audit row per leg: the counter restarts at the next undock.
            $this->audit->recordNow(AuditType::BERTH_REJECTED, null, $user, [
                'settlementId' => $settlementId,
                'originId' => $outcome->state->berth?->originId,
                'retryAfterMs' => \is_int($outcome->rejection->details['retryAfterMs'] ?? null) ? $outcome->rejection->details['retryAfterMs'] : null,
            ]);
        }

        return $outcome;
    }

    public function undock(User $user): CommandOutcome
    {
        return $this->runner->run(self::id($user), new Undock());
    }

    private static function id(User $user): int
    {
        return $user->getId() ?? throw new \LogicException('Only stored accounts have a captain.');
    }
}
