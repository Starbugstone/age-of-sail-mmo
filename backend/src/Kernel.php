<?php

namespace App;

use App\World\SharedData;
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
        // Only the web server keeps OPcache between requests; a single command reads the JSON quicker.
        // App\Tests\TestKernel, which boots once per request in one process, names its own folder.
        $keep = 'prod' === $this->environment && 'cli' !== \PHP_SAPI && filter_var(\ini_get('opcache.enable'), \FILTER_VALIDATE_BOOL);
        if ('prod' === $this->environment) {
            // Library deprecations are read in dev and CI, not logged again on every request.
            $_SERVER['DOCTRINE_DEPRECATIONS'] ??= 'none';
        }
        SharedData::compileInto($keep ? $this->getCacheDir().'/shared-data' : null);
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

        // The controller writes the release marker before warming the container.
        // Local builds keep reading the sources, even after an online build.
        $root = $this->getProjectDir();
        $data = is_file($root.'/public/release.txt') ? '/var/game-data' : '/../shared/data';

        return $this->microKernelParameters() + ['app.shared_data_dir' => $root.$data];
    }
}
