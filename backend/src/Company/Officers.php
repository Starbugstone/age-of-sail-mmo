<?php

declare(strict_types=1);

namespace App\Company;

use App\World\SharedData;

/**
 * The twelve officers and every rule about them (docs/ships-company.md). Mirrors
 * frontend/apps/ocean-lab/src/atlas/company/companyRules.ts; both pin shared/data/captain/company-parity.json.
 * Pure: callers pass ports, distances and the log's figures in.
 *
 * @phpstan-type Effect array<string,int|bool>
 * @phpstan-type Haggle array{buy?:int,sell?:int}
 * @phpstan-type Officer array{id:string,name:string,taverns:list<string>,signMinor:int,wageMinor:int,effects:Effect,grows:string,levels:array{int,int},forks:list<array{id:string,effects:Effect}>}
 * @phpstan-type Trait array{id:string,effects:array<string,int>,bit?:int}
 * @phpstan-type Terms array{berthRanks:list<string>,maxPaydayNmi:int,settledWagePercent:int,greatPortRank:int,smallPortRank:int,dealMinor:int,letterPorts:int,letterHours:int,foods:list<string>,officers:list<Officer>}
 */
final class Officers
{
    /** The pilot stays below since the ship made sail in the dark. */
    public const ASLEEP = 1 << 22;
    /** The sun's height below which it is dark, as the log's lookout has it. */
    public const DARK_DEG = -6;
    /** The pilot's edge holds from the wind to this angle off it. */
    public const CLOSE_DEG = 65.0;
    /** Shipyard refits use the bits below these (App\Shipyard\Refits). */
    private const FIRST_BIT = 10;
    /** Officers whose work movement plans feel, three bits each: aboard, first speciality, second. */
    private const AT_SEA = ['pilot', 'boatswain', 'naturalist', 'cartographer'];
    private const METRES_PER_100_NMI = 185_200;
    /** The captain's own traits that work at sea have one bit each, from here on. */
    private const FIRST_TRAIT = 23;

    /** @var Terms */
    public readonly array $terms;
    /** @var array<string,Officer> */
    public readonly array $all;
    /** @var array<string,Trait> */
    private readonly array $traits;

    public function __construct(private readonly string $sharedDataDir)
    {
        /** @var Terms $terms */
        $terms = SharedData::json($sharedDataDir.'/captain/officers.json');
        $this->terms = $terms;
        $this->all = array_column($terms['officers'], null, 'id');
        /** @var array{traits:list<Trait>} $callings */
        $callings = SharedData::json($sharedDataDir.'/captain/callings/callings.json');
        $this->traits = array_column($callings['traits'], null, 'id');
    }

    /** Aboard and paid: whether other rules, such as a story's options, may count on this officer. */
    public static function aboard(CompanyState $company, string $id): bool
    {
        return !$company->unpaid && \in_array($id, $company->crew, true);
    }

    /** Berths a captain of this renown has. */
    public function berths(int $renown): int
    {
        /** @var array{ranks:list<array{title:string,renown:int}>} $log */
        $log = SharedData::json($this->sharedDataDir.'/captain/log.json');
        $need = array_column($log['ranks'], 'renown', 'title');

        return \count(array_filter($this->terms['berthRanks'], static fn (string $rank): bool => $renown >= $need[$rank]));
    }

    /** 1 to 3. The speciality is chosen at 3. */
    public function level(CompanyState $company, string $id): int
    {
        return 1 + \count(array_filter($this->all[$id]['levels'], static fn (int $need): bool => ($company->xp[$id] ?? 0) >= $need));
    }

    /**
     * What an officer does now, or null when not aboard or not paid.
     *
     * @return Effect|null
     */
    public function effects(CompanyState $company, string $id): ?array
    {
        return self::aboard($company, $id) ? $this->skill($id, $company->forks[$id] ?? null) : null;
    }

    /** @return Effect */
    private function skill(string $id, ?int $fork): array
    {
        $officer = $this->all[$id];

        return [...$officer['effects'], ...(null === $fork ? [] : $officer['forks'][$fork]['effects'])];
    }

    /** What the captain's own traits add to an effect (docs/commissions.md#traits). They need no pay. */
    private function own(CompanyState $company, string $effect): int
    {
        return array_sum(array_map(fn (string $id): int => $this->traits[$id]['effects'][$effect] ?? 0, $company->traits));
    }

    /** The same for traits whose bits a movement plan carries. */
    private function carried(int $flags, string $effect): int
    {
        $sum = 0;
        foreach ($this->traits as $trait) {
            if (isset($trait['bit']) && 0 !== ($flags & (1 << (self::FIRST_TRAIT + $trait['bit'])))) {
                $sum += $trait['effects'][$effect] ?? 0;
            }
        }

        return $sum;
    }

    /** Hold taken by the officers' gear, in kg. Negative when somebody found room. It is theirs, paid or not. */
    public function spaceKg(CompanyState $company): int
    {
        return $this->own($company, 'spaceKg') + array_sum(array_map(fn (string $id): int => (int) ($this->skill($id, $company->forks[$id] ?? null)['spaceKg'] ?? 0), $company->crew));
    }

    /** The bits movement plans carry for the officers at work under this load and the captain's own traits. */
    public function flags(CompanyState $company, int $loadPermille): int
    {
        $flags = 0;
        foreach ($company->traits as $id) {
            $flags |= isset($this->traits[$id]['bit']) ? 1 << (self::FIRST_TRAIT + $this->traits[$id]['bit']) : 0;
        }
        foreach (self::AT_SEA as $i => $id) {
            $skill = $this->effects($company, $id);
            if (null !== $skill && $loadPermille <= ($skill['maxLoad'] ?? 1000)) {
                $flags |= 1 << (self::FIRST_BIT + 3 * $i);
                if (isset($company->forks[$id])) {
                    $flags |= 1 << (self::FIRST_BIT + 3 * $i + 1 + $company->forks[$id]);
                }
            }
        }

        return $flags;
    }

    /**
     * Reads flags() back: what this officer does for the plan, or null.
     *
     * @return Effect|null
     */
    public function atSea(int $flags, string $id): ?array
    {
        $bits = $flags >> (self::FIRST_BIT + 3 * (int) array_search($id, self::AT_SEA, true));
        if (0 === ($bits & 1)) {
            return null;
        }
        $skill = $this->skill($id, 0 !== ($bits & 2) ? 0 : (0 !== ($bits & 4) ? 1 : null));

        return 'pilot' === $id && 0 !== ($flags & self::ASLEEP) && true === $skill['daylight'] ? null : $skill;
    }

    /**
     * What the pilot, the boatswain and the captain add to her movement, in percent.
     *
     * @return array{gather:int,turn:int,edge:int}
     */
    public function seamanship(int $flags): array
    {
        $boatswain = $this->atSea($flags, 'boatswain');

        return [
            'gather' => (int) ($boatswain['gather'] ?? 0) + $this->carried($flags, 'gather'),
            'turn' => (int) ($boatswain['turn'] ?? 0) + $this->carried($flags, 'turn'),
            'edge' => (int) ($this->atSea($flags, 'pilot')['closeHauled'] ?? 0) + $this->carried($flags, 'closeHauled'),
        ];
    }

    /** How far places are logged, in percent of the usual distance. */
    public function placesPercent(int $flags, bool $dark): int
    {
        $skill = $this->atSea($flags, 'cartographer');

        $eyes = $this->carried($flags, 'places') + ($dark ? $this->carried($flags, 'nightPlaces') : 0);

        return 100 + $eyes + (null === $skill || ($dark && true === $skill['byDay']) ? 0 : (int) $skill['places']);
    }

    /** How far a creature is known, in percent of the usual distance. */
    public function creaturesPercent(int $flags, float $knots): int
    {
        $skill = $this->atSea($flags, 'naturalist');

        return 100 + $this->carried($flags, 'creatures') + (null === $skill || $knots > (int) $skill['maxKn'] ? 0 : (int) $skill['creatures']);
    }

    /** The officers' bits as the page reads them. */
    public static function hands(int $flags): int
    {
        return $flags >> self::FIRST_BIT;
    }

    /** Making sail from rest decides whether the pilot takes the watch. */
    public static function makeSail(int $flags, bool $dark): int
    {
        return $dark ? $flags | self::ASLEEP : $flags & ~self::ASLEEP;
    }

    /**
     * What the smuggler, the chaplain and the captain take off or add in towns below the great and regional ports.
     *
     * @return Haggle
     */
    public function haggleAt(CompanyState $company, int $gunPairs, int $portRank): array
    {
        return $portRank < $this->terms['smallPortRank'] ? [] : array_filter([
            'buy' => (int) ($this->effects($company, 'smuggler')['smallBuy'] ?? 0) + $this->own($company, 'smallBuy'),
            'sell' => (int) ($this->armed($company, 'chaplain', $gunPairs)['smallSell'] ?? 0) + $this->own($company, 'smallSell'),
        ]);
    }

    /** @return Haggle what an outpost pays on top */
    public function haggleOffshore(CompanyState $company, int $gunPairs): array
    {
        return array_filter(['sell' => (int) ($this->armed($company, 'surgeon', $gunPairs)['outpost'] ?? 0) + $this->own($company, 'outpost')]);
    }

    /** @param Haggle $haggle */
    public static function haggled(int $total, bool $buy, array $haggle): int
    {
        return $buy ? $total - intdiv($total * ($haggle['buy'] ?? 0), 100) : $total + intdiv($total * ($haggle['sell'] ?? 0), 100);
    }

    public function toll(CompanyState $company, int $gunPairs, int $amount): int
    {
        return $amount - intdiv($amount * ((int) ($this->armed($company, 'gunner', $gunPairs)['toll'] ?? 0) + $this->own($company, 'toll')), 100);
    }

    public function repairPrice(CompanyState $company, int $price): int
    {
        return $price - intdiv($price * ((int) ($this->effects($company, 'carpenter')['repairs'] ?? 0) + $this->own($company, 'repairs')), 100);
    }

    /** Crates in the net, with the fishing master's own and the captain's. */
    public function haul(CompanyState $company, int $units): int
    {
        $more = static fn (int $per): int => $per > 0 ? intdiv($units, $per) : 0;

        return $units + $more((int) ($this->effects($company, 'fisher')['cratesPer'] ?? 0)) + $more($this->own($company, 'cratesPer'));
    }

    /** @return Effect|null an officer who minds how many pairs of guns are mounted */
    private function armed(CompanyState $company, string $id, int $gunPairs): ?array
    {
        $skill = $this->effects($company, $id);

        return null !== $skill && $gunPairs >= ($skill['minPairs'] ?? 0) && $gunPairs <= ($skill['maxPairs'] ?? 99) ? $skill : null;
    }

    /**
     * What a receipt means for the officers: shares they are owed at the next payday and what they
     * learn. The same state when it means nothing.
     *
     * @param array<string,mixed> $receipt
     */
    public function worked(CompanyState $company, string $command, array $receipt, int $portRank): CompanyState
    {
        if ([] === $company->crew || $company->unpaid) {
            return $company;
        }
        $number = static fn (string $field): int => \is_int($receipt[$field] ?? null) ? $receipt[$field] : 0;
        $side = $receipt['side'] ?? '';
        $total = $number('total');
        $profit = max(0, $number('profit'));
        $small = $portRank >= $this->terms['smallPortRank'];
        // A crate at a time teaches nobody anything.
        $deal = $total >= $this->terms['dealMinor'] ? 1 : 0;
        $owed = 0;
        $learnt = [];
        if ('fishing' === $command && 'haul' === $side) {
            $owed = $number('units') * (int) ($this->effects($company, 'fisher')['crateMinor'] ?? 0);
            $learnt['crates'] = $number('units');
        } elseif ('outpost' === $command || ('market' === $command && 'sell' === $side)) {
            $owed = intdiv($profit * (int) ($this->effects($company, 'supercargo')['cut'] ?? 0), 100);
            $learnt['sales'] = $profit > 0 ? $deal : 0;
            if ('outpost' === $command) {
                $learnt['outposts'] = $deal;
            } elseif ($portRank === $this->terms['greatPortRank']) {
                $owed += intdiv($total * (int) ($this->effects($company, 'smuggler')['customs'] ?? 0), 100);
            } elseif ($small) {
                $learnt['bargains'] = $deal;
            }
        } elseif ('market' === $command && $small) {
            $learnt['bargains'] = $deal;
        } elseif (\in_array($command, ['toll', 'signal', 'kraken_prize'], true)) {
            $learnt['parleys'] = 1;
        }
        $xp = $this->learn($company, $learnt);

        return 0 === $owed && $xp === $company->xp ? $company : $company->with(['owed' => $company->owed + $owed, 'xp' => $xp]);
    }

    /**
     * Docking in a new port: wages for the distance since the last payday, then what the purse can
     * pay of everything owed. Unpaid officers earn, learn and do nothing, so a debt never grows.
     *
     * @return array{CompanyState,int} the company after it and the silver to pay
     */
    public function payday(CompanyState $company, string $port, float $metres, int $finds, bool $food, int $purse): array
    {
        $changes = ['port' => $port, 'met' => $this->metAt($company, $port), 'finds' => $finds];
        $owed = $company->owed;
        if ([] !== $company->crew && !$company->unpaid) {
            $metres = min((int) $metres, intdiv(self::METRES_PER_100_NMI * $this->terms['maxPaydayNmi'], 100));
            $owed += $this->wages($company, $metres, $food);
            $changes['xp'] = $this->learn($company, ['miles' => intdiv(100 * $metres, self::METRES_PER_100_NMI), 'finds' => max(0, $finds - $company->finds)]);
        }
        $paid = min($purse, $owed);

        return [$company->with([...$changes, 'owed' => $owed - $paid, 'unpaid' => $owed > $paid, 'paid' => $paid]), $paid];
    }

    /** @return list<string> everyone found, with whoever waits in this port */
    public function metAt(CompanyState $company, string $port): array
    {
        $here = array_filter($this->all, static fn (array $officer): bool => \in_array($port, $officer['taverns'], true));

        return array_values(array_unique([...$company->met, ...array_keys($here)]));
    }

    /** Wages for a passage of this length. */
    public function wages(CompanyState $company, int $metres, bool $food): int
    {
        $sum = 0;
        $galley = $this->effects($company, 'cook');
        $fed = null !== $galley && ($food || true !== $galley['food']) ? (int) $galley['galley'] : 0;
        $table = $this->own($company, 'galley');
        foreach ($company->crew as $id) {
            $rate = intdiv($this->wage($company, $id) * (100 - $table - ('cook' === $id ? 0 : $fed)), 100);
            $sum += intdiv($rate * $metres, self::METRES_PER_100_NMI);
        }

        return $sum;
    }

    /** What an officer asks for 100 nautical miles before the cook has a word. Lower once settled in. */
    private function wage(CompanyState $company, string $id): int
    {
        $rate = $this->all[$id]['wageMinor'];

        return 1 === $this->level($company, $id) ? $rate : intdiv($rate * $this->terms['settledWagePercent'], 100);
    }

    /** What an officer asks before coming aboard. */
    public function signFee(CompanyState $company, string $id): int
    {
        return intdiv($this->all[$id]['signMinor'] * (100 - $this->own($company, 'signing')), 100);
    }

    /** How many letters wait in every new port. */
    public function lettersDue(CompanyState $company): int
    {
        return (int) ($this->effects($company, 'supercargo')['letters'] ?? 0) + $this->own($company, 'letters');
    }

    /**
     * The large ports whose prices reach the ship here: a few neighbours, taken in turn, but
     * not the one the ship comes from.
     *
     * @param array<string,array{rank:int,pos:array{x:float|int,z:float|int},...}> $ports
     *
     * @return list<string>
     */
    public function letters(CompanyState $company, string $port, ?string $from, array $ports, int $now): array
    {
        $count = $this->lettersDue($company);
        if (0 === $count) {
            return [];
        }
        $here = $ports[$port]['pos'];
        $near = [];
        foreach ($ports as $id => $town) {
            if ($town['rank'] < $this->terms['smallPortRank'] && $id !== $port && $id !== $from) {
                $near[$id] = hypot($town['pos']['x'] - $here['x'], $town['pos']['z'] - $here['z']);
            }
        }
        asort($near);
        $near = \array_slice(array_keys($near), 0, $this->terms['letterPorts']);
        $turn = intdiv($now, 3_600_000 * $this->terms['letterHours']);

        return array_map(static fn (int $i): string => $near[($turn + $i) % \count($near)], range(0, $count - 1));
    }

    /**
     * Signs an officer on. An officer who served before also answers a letter from any great port.
     *
     * @throws \DomainException with the reason
     */
    public function hire(CompanyState $company, string $id, string $port, int $portRank, int $renown, int $finds): CompanyState
    {
        $officer = $this->all[$id] ?? throw new \DomainException('Nobody by that name.');
        if (\in_array($id, $company->crew, true)) {
            throw new \DomainException($officer['name'].' is already aboard.');
        }
        if (!\in_array($port, $officer['taverns'], true) && !(isset($company->xp[$id]) && $portRank === $this->terms['greatPortRank'])) {
            throw new \DomainException($officer['name'].' is not in this port.');
        }
        if ($company->unpaid) {
            throw new \DomainException('Pay your officers first. Word gets round.');
        }
        if (\count($company->crew) >= $this->berths($renown)) {
            throw new \DomainException('Every berth is taken. Put an officer ashore, or earn a higher rank.');
        }

        return $company->with([
            'crew' => [...$company->crew, $id], 'met' => array_values(array_unique([...$company->met, $id])),
            'xp' => [...$company->xp, $id => $company->xp[$id] ?? 0], 'port' => $port, 'finds' => $finds, 'paid' => 0,
        ]);
    }

    /** @throws \DomainException with the reason */
    public function release(CompanyState $company, string $id): CompanyState
    {
        if (!\in_array($id, $company->crew, true)) {
            throw new \DomainException('That officer is not aboard.');
        }

        return $company->with(['crew' => array_values(array_diff($company->crew, [$id]))]);
    }

    /** @throws \DomainException with the reason */
    public function specialise(CompanyState $company, string $id, int $fork): CompanyState
    {
        if (!\in_array($id, $company->crew, true) || !isset($this->all[$id]['forks'][$fork])) {
            throw new \DomainException('That officer is not aboard.');
        }
        if (3 !== $this->level($company, $id) || isset($company->forks[$id])) {
            throw new \DomainException('There is nothing to choose now.');
        }

        return $company->with(['forks' => [...$company->forks, $id => $fork]]);
    }

    /**
     * @param array<string,int> $learnt what was done, by measure
     *
     * @return array<string,int>
     */
    private function learn(CompanyState $company, array $learnt): array
    {
        $xp = $company->xp;
        foreach ($company->crew as $id) {
            $xp[$id] += $learnt[$this->all[$id]['grows']] ?? 0;
        }

        return $xp;
    }
}
