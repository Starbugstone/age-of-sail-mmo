<?php

declare(strict_types=1);

namespace App\Weather;

/** Sea state preset ids, the keys of shared/data/ocean/weather.json "presets". */
enum SeaState: string
{
    case Calm = 'calm';
    case Breeze = 'breeze';
    case Rough = 'rough';
    case Storm = 'storm';
}
