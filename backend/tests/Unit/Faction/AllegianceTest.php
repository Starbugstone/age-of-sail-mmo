<?php

declare(strict_types=1);

namespace App\Tests\Unit\Faction;

use App\Faction\SignalRules;
use App\Market\MarketRefusal;
use PHPUnit\Framework\TestCase;

/** Fleet standing steps. atlas/factions.test.ts reads the same samples. */
final class AllegianceTest extends TestCase
{
    private const DATA = __DIR__.'/../../../../shared/data';
    private SignalRules $rules;

    protected function setUp(): void
    {
        $this->rules = new SignalRules(self::DATA);
    }

    public function testTheStepsMatchTheSharedSamples(): void
    {
        /** @var list<array{reputation:int,side:string,label:string,signals:list<string>,rivals:list<string>}> $samples */
        $samples = json_decode((string) file_get_contents(self::DATA.'/economy/standing-parity.json'), true, 8, \JSON_THROW_ON_ERROR);
        self::assertNotEmpty($samples);
        foreach ($samples as $sample) {
            $score = $sample['reputation'];
            self::assertSame($sample['side'], $this->rules->side($score), (string) $score);
            self::assertSame($sample['label'], $this->rules->allegiance($score), (string) $score);
            self::assertSame($sample['rivals'], array_values(array_filter(['Merchants', 'Pirates'], fn (string $crew): bool => $this->rules->hostile($crew, $score))), (string) $score);
            $signals = array_filter(['warn', 'menace', 'report', 'inform'], fn (string $action): bool => null !== $this->after($score, $action));
            self::assertSame($sample['signals'], array_values($signals), (string) $score);
        }
    }

    public function testNoSignalCarriesAFleetFromOneSideIntoTheOther(): void
    {
        for ($score = -100; $score <= 100; ++$score) {
            foreach (['warn', 'menace', 'report', 'inform'] as $action) {
                $after = $this->after($score, $action);
                if (null !== $after) {
                    self::assertFalse($this->rules->opposed($score, $after), "$action from $score");
                }
            }
        }
    }

    public function testOnlyTheTwoSidesAreOpposed(): void
    {
        self::assertTrue($this->rules->opposed(-15, 15));
        self::assertTrue($this->rules->opposed(100, -100));
        foreach ([[0, 0], [0, -15], [0, 15], [-14, 14], [-15, -100], [15, 100]] as [$one, $other]) {
            self::assertFalse($this->rules->opposed($one, $other));
            self::assertFalse($this->rules->opposed($other, $one));
        }
    }

    /** The reputation after a signal, or null when the fleet's side may not send it. A full score still counts as allowed. */
    private function after(int $score, string $action): ?int
    {
        $target = \in_array($action, ['warn', 'menace'], true) ? 'Merchants' : 'Pirates';
        try {
            $after = $this->rules->signal([...SignalRules::NEUTRAL, 'reputation' => $score], 1800000000000, -3, $target, 100, $action)->receipt['reputation'] ?? null;
            self::assertIsInt($after);

            return $after;
        } catch (MarketRefusal $e) {
            self::assertSame('invalid_signal', $e->reason);

            return null;
        }
    }
}
