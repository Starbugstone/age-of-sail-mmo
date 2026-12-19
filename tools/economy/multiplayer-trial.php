<?php

declare(strict_types=1);

namespace EconomyTrial;

require __DIR__.'/../../backend/vendor/autoload.php';
require __DIR__.'/weather-trial.php';
require __DIR__.'/multiplayer/Sea.php';
require __DIR__.'/multiplayer/Market.php';
require __DIR__.'/multiplayer/Fleet.php';
require __DIR__.'/multiplayer/Buyouts.php';

function run(int $days): array
{
    $dir = __DIR__.'/../../shared/data';
    $routes = array_unique(array_column(Fleet::COHORT, 0));
    $sea = new Sea($dir, [...$routes, 354, 371], $days);
    $active = [];
    foreach ($routes as $route) {
        $lane = $sea->routes[$route];
        $active[$lane['a']] = $active[$lane['b']] = true;
    }
    $control = new Fleet($sea, 0);
    $fleets = [
        'small' => new Fleet($sea, 10),
        'medium' => new Fleet($sea, 50),
        'large' => new Fleet($sea, 100),
        'equalCapital' => new Fleet($sea, 100, 1),
    ];
    for ($at = $sea->start; $at < $sea->end; $at += $sea->step) {
        $frames = [];
        foreach ($active as $port => $_) {
            $frames[] = $sea->frame($port, $at);
        }
        $control->bell($at, $frames);
        foreach ($fleets as $fleet) {
            $fleet->bell($at, $frames);
        }
    }

    return [
        'start' => gmdate('c', intdiv($sea->start, 1000)), 'days' => $days, 'markets' => count($active),
        'noPlayers' => $control->report(),
        'fleets' => array_map(static fn (Fleet $fleet) => $fleet->report(), $fleets),
        'buyouts' => buyouts($sea),
    ];
}

if (__FILE__ === realpath($argv[0])) {
    $start = hrtime(true);
    echo json_encode(run(30), JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)."\n";
    fprintf(STDERR, "%.2f seconds, %.1f MiB peak PHP allocation\n", (hrtime(true) - $start) / 1e9, memory_get_peak_usage(true) / 1048576);
}
