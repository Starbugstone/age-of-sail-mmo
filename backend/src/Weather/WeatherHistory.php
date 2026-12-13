<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * Memoised station reads for many past instants in one request, e.g. a voyage evaluation
 * (docs/movement-sync.md#offline-voyages). The rows in effect at t change only at a publication's
 * effective time, so instants with no publication between them share one read and give the
 * answer WeatherStore::neighbourhood() would. Instants after $horizonMs are read directly.
 *
 * @phpstan-import-type PublishedRow from WeatherStore
 */
final class WeatherHistory
{
    /** Exclusive lower end of the window whose publications are known. */
    private ?int $afterMs = null;

    /** @var list<int> effective times in (afterMs, horizonMs], ascending */
    private array $publications = [];

    /** @var array<string, array<string, list<PublishedRow>>> */
    private array $memo = [];

    public function __construct(private readonly WeatherStore $store, private readonly int $horizonMs)
    {
    }

    /**
     * @param list<string> $ids
     *
     * @return array<string, list<PublishedRow>>
     */
    public function neighbourhood(array $ids, int $atMs): array
    {
        if ($atMs > $this->horizonMs) {
            return $this->store->neighbourhood($ids, $atMs);
        }
        if (null === $this->afterMs || $atMs <= $this->afterMs) {
            $this->afterMs = $atMs - 1;
            $this->publications = $this->store->publicationTimes($this->afterMs, $this->horizonMs);
            $this->memo = [];
        }
        $bucket = 'base';
        foreach ($this->publications as $effectiveAtMs) {
            if ($effectiveAtMs > $atMs) {
                break;
            }
            $bucket = (string) $effectiveAtMs;
        }
        $key = implode(',', $ids).'@'.$bucket;
        if (\count($this->memo) >= 256) {
            $this->memo = [];
        }

        return $this->memo[$key] ??= $this->store->neighbourhood($ids, $atMs);
    }
}
