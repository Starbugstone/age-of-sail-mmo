<?php
declare(strict_types=1);

require_once __DIR__ . '/daily-fishing.php';

/** Reuse the public fishingDay draw for schedules. Keep private outcome rolls separate. */
function regionalEvents(string $regionId, array $day, array $contracts): array
{
    fishingId($regionId);
    $utcDay = fishingInteger($day['utcDay'] ?? null, 0, 0xffffffff);
    $seed = fishingInteger($day['seed'] ?? null, 0, 0xffffffff);
    $sites = $contracts['rescue']['sites'] ?? null;
    if (!is_array($sites) || !array_is_list($sites) || !$sites) {
        throw new InvalidArgumentException('Expected rescue sites');
    }

    // Keep the order and rush window in sync with contracts.ts and patrol.ts.
    $kinds = ['rescue', 'catch', 'warrant'];
    $afterSec = 14;
    $maxDelaySec = 4;
    $key = "$regionId/events/1/$utcDay/$seed";
    return [
        'utcDay' => $utcDay,
        'seed' => $seed,
        'merchantSeed' => scheduleWord("$key/merchants"),
        'rescueIndex' => scheduleWord("$key/rescue") % count($sites),
        'featured' => $kinds[scheduleWord("$key/commission") % count($kinds)],
        'rushAfterSec' => $afterSec + scheduleWord("$key/kestrel") % ($maxDelaySec + 1),
    ];
}
