<?php

use Symfony\Component\Dotenv\Dotenv;

require dirname(__DIR__).'/vendor/autoload.php';

(new Dotenv())->bootEnv(dirname(__DIR__).'/.env');

// ParaTest gives each worker its own database (TEST_TOKEN). The cron and weather locks are files, so they
// need a folder per worker too: otherwise a test finds the locks of the test running beside it.
if (isset($_SERVER['TEST_TOKEN'])) {
    $_SERVER['LOCK_DSN'] = $_ENV['LOCK_DSN'] = 'flock://'.sys_get_temp_dir().'/aos-test-locks-'.$_SERVER['TEST_TOKEN'];
}

if ($_SERVER['APP_DEBUG']) {
    umask(0000);
}
