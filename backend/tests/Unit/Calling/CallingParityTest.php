<?php

declare(strict_types=1);

namespace App\Tests\Unit\Calling;

use App\Calling\Boards;
use App\Calling\CallingRecord;
use App\Calling\CallingRules;
use App\Calling\TaskState;
use App\Market\MarketRules;
use App\Tests\Unit\Movement\MovementFixtures;
use App\World\WorldMap;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/**
 * Solo voyages draw, move and pay commissions with their own copy of the rules
 * (frontend/apps/ocean-lab/src/atlas/calling). Both pin the same fixture.
 */
final class CallingParityTest extends TestCase
{
    /** @var array<string,mixed> */
    private array $fixture;
    private CallingRules $rules;

    protected function setUp(): void
    {
        $dir = MovementFixtures::sharedDataDir();
        $this->fixture = json_decode((string) file_get_contents($dir.'/captain/callings/parity.json'), true, 32, \JSON_THROW_ON_ERROR);
        $this->rules = new CallingRules($dir);
    }

    public function testTheSamePapersHangOnTheBoards(): void
    {
        $dir = MovementFixtures::sharedDataDir();
        $world = new WorldMap($dir, new ArrayAdapter());
        $market = new MarketRules($dir);
        foreach ($this->fixture['drawn'] as ['seed' => $seed, 'port' => $port, 'at' => $at, 'offers' => $offers]) {
            $boards = new Boards($dir, $this->rules, $market, $world, $seed);
            self::assertSame($offers, $boards->at($port, $at), $port);
        }
        self::assertSame([], (new Boards($dir, $this->rules, $market, $world))->at('atlantis', 0));
    }

    public function testTheSameDeedsMoveAndPayTheSame(): void
    {
        $record = new CallingRecord();
        foreach ($this->fixture['played'] as $played) {
            $offer = $played['offer'];
            $task = CallingRules::start(new TaskState(), $offer);
            foreach ($played['deeds'] as $i => ['deed' => $deed, 'port' => $port, 'task' => $expected]) {
                $task = $this->rules->advance($task, $deed, $port);
                self::assertSame($expected, $task->jsonSerialize(), $offer['work'].' '.$i);
            }
            self::assertNotNull($task->now);
            self::assertTrue($this->rules->turning($task->now));
            self::assertSame($played['pays'], [$this->rules->pay($offer, 0, $record), $this->rules->pay($offer, 1, $record)], $offer['work']);
            self::assertSame($played['port'], $this->rules->portOf($offer, $played['end']));
            $record = $this->rules->finished($record, $task->now, $played['end'], $played['at']);
            self::assertEquals([...$played['record'], 'badge' => $played['badge']], $record->toArray(), $offer['work']);
            self::assertEquals($record, CallingRecord::read(json_encode($record, \JSON_THROW_ON_ERROR)));
            self::assertEquals($task, TaskState::read(json_encode($task, \JSON_THROW_ON_ERROR)));
        }
        $everything = CallingRecord::read(json_encode([...$this->fixture['everything'], 'badge' => ''], \JSON_THROW_ON_ERROR));
        foreach ($this->fixture['carried'] as ['set' => $set, 'allowed' => $allowed]) {
            self::assertSame($allowed, [$this->rules->mayCarry($record, $set), $this->rules->mayCarry($everything, $set)], implode(',', $set));
        }
    }
}
