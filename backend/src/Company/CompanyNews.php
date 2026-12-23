<?php

declare(strict_types=1);

namespace App\Company;

use Symfony\Contracts\Service\ResetInterface;

/** What this request changed in its own captain's company, for the answer (App\Log\LogAnswer). */
final class CompanyNews implements ResetInterface
{
    private ?CompanyState $changed = null;

    public function tell(CompanyState $company): void
    {
        $this->changed = $company;
    }

    public function news(): ?CompanyState
    {
        return $this->changed;
    }

    public function reset(): void
    {
        $this->changed = null;
    }
}
