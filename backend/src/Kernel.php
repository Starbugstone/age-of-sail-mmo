<?php

namespace App;

use Symfony\Bundle\FrameworkBundle\Kernel\MicroKernelTrait;
use Symfony\Component\HttpKernel\Kernel as BaseKernel;

class Kernel extends BaseKernel
{
    use MicroKernelTrait;

    /**
     * The application works in UTC whatever the host default is (the Docker image keeps
     * Europe/Paris on purpose, see .docker/README.md). Doctrine stores DATETIME values in UTC.
     */
    public function boot(): void
    {
        date_default_timezone_set('UTC');
        parent::boot();
    }

    /**
     * @return list<string> An array of allowed values for APP_ENV
     */
    private function getAllowedEnvs(): array
    {
        return ['prod', 'dev', 'test'];
    }
}
