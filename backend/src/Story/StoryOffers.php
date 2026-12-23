<?php

declare(strict_types=1);

namespace App\Story;

use App\Movement\MovementData;
use App\Movement\MovementStore;
use App\Movement\Pose;
use Symfony\Component\DependencyInjection\Attribute\AutowireServiceClosure;

/**
 * Lets a story find a ship while the server already holds her: on docking, and on a poll whose
 * lookout reports (docs/stories.md#what-an-action-costs). One read, and one write when something changed.
 *
 * @phpstan-import-type MovementRow from MovementStore
 */
final class StoryOffers
{
    /** @param \Closure():StoryRules $rules every poll builds this service and few of them look */
    public function __construct(
        private readonly StoryStore $store,
        private readonly MovementData $data,
        #[AutowireServiceClosure(StoryRules::class)] private readonly \Closure $rules,
    ) {
    }

    /** @param MovementRow $ship locked by the caller */
    public function look(array $ship, int $now): void
    {
        if (!isset($ship['captain_id']) || isset($ship['town_walk']['outpost'])) {
            return;
        }
        $row = $this->store->find($ship['captain_id'], lock: true);
        if (null === $row) {
            return;
        }
        $rules = ($this->rules)();
        $coast = $this->data->coastGuard();
        $room = $rules->config['sea']['waterM'];
        $water = static fn (int $x, int $z): bool => null === $coast->check($x, $z) && $coast->clearance($x, $z, $room) >= $room;
        if ($rules->offer($row['state'], $row['seed'], $this->situation($ship, $ship['plan']->evaluate(min($now, $ship['plan_end_ms'])), $now), $water)) {
            $this->store->save($ship['captain_id'], $row);
        }
    }

    /** @param MovementRow $ship */
    public function situation(array $ship, Pose $pose, int $now): Situation
    {
        $visit = $ship['town_walk'] ?? null;
        $docked = null !== $visit && !isset($visit['outpost']) && \is_string($visit['port'] ?? null) ? $visit['port'] : null;

        return new Situation($pose->x, $pose->z, $pose->h, $docked, $this->data->solarElevationDeg($pose->x, $pose->z, $now) < ($this->rules)()->config['nightBelowDeg'], $now);
    }
}
