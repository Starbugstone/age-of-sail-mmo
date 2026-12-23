<?php

declare(strict_types=1);

namespace App\Crisis;

use Symfony\Contracts\Service\ResetInterface;

/**
 * What this request has to say about the town in trouble, for the answer (App\Log\LogAnswer). Apart
 * from Crises because every answer asks for it: also the readiness check of a release without its
 * game data or its market seed, which must fail with its own 503.
 *
 * @phpstan-import-type Stage from Schedule
 *
 * @phpstan-type Page array{v:string,id:int,kind:string,port:string,stage:Stage,untilMs:int,goal:int,got:int,fleets:int,yours:int,met?:true}
 * @phpstan-type News Page|array{v:'calm'}
 */
final class CrisisNews implements ResetInterface
{
    /** @var News|null */
    private ?array $news = null;

    /** @param News|null $news null when the page holds this very state */
    public function tell(?array $news): void
    {
        $this->news = $news;
    }

    /** @return News|null */
    public function news(): ?array
    {
        return $this->news;
    }

    public function reset(): void
    {
        $this->news = null;
    }
}
