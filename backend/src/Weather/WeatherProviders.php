<?php

declare(strict_types=1);

namespace App\Weather;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Picks the provider named by WEATHER_PROVIDER: none (default in dev), fixture (tests),
 * met-norway (production) or open-meteo (non-commercial use only).
 */
final class WeatherProviders
{
    public function __construct(
        #[Autowire('%env(WEATHER_PROVIDER)%')]
        private readonly string $selected,
        private readonly FixtureProvider $fixture,
        private readonly OpenMeteoProvider $openMeteo,
        private readonly MetNorwayProvider $metNorway,
    ) {
    }

    /** Null when live weather is disabled; every region then reads the fallback preset. */
    public function selected(): ?WeatherProvider
    {
        return match ($this->selected) {
            'none', '' => null,
            'fixture' => $this->fixture,
            'open-meteo' => $this->openMeteo,
            MetNorwayProvider::NAME => $this->metNorway,
            default => throw new \InvalidArgumentException(\sprintf('WEATHER_PROVIDER "%s" is not none, fixture, met-norway or open-meteo.', $this->selected)),
        };
    }
}
