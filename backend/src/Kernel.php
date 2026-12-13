<?php

namespace App;

use Symfony\Bundle\FrameworkBundle\Kernel\MicroKernelTrait;
use Symfony\Component\HttpKernel\Kernel as BaseKernel;

class Kernel extends BaseKernel
{
    use MicroKernelTrait {
        getKernelParameters as private microKernelParameters;
    }

    /** The values APP_ENV may take. */
    private const ALLOWED_ENVS = ['prod', 'dev', 'test'];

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
     * Refuses any other APP_ENV when the container is built, as Symfony 8's getAllowedEnvs()
     * does. Symfony 7.4 has no such hook.
     *
     * @return array<string, mixed>
     */
    protected function getKernelParameters(): array
    {
        if (!\in_array($this->environment, self::ALLOWED_ENVS, true)) {
            throw new \InvalidArgumentException(\sprintf('The environment "%s" is not allowed: use %s.', $this->environment, implode(', ', self::ALLOWED_ENVS)));
        }

        return $this->microKernelParameters();
    }
}
