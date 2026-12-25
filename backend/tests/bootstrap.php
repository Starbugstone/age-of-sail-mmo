<?php

use Symfony\Component\Dotenv\Dotenv;

require dirname(__DIR__).'/vendor/autoload.php';

(new Dotenv())->bootEnv(dirname(__DIR__).'/.env');

// ParaTest gives each worker its own database (TEST_TOKEN). The cron and weather locks are files, so they
// need a folder per worker too: otherwise a test finds the locks of the test running beside it.
if (isset($_SERVER['TEST_TOKEN'])) {
    $_SERVER['LOCK_DSN'] = $_ENV['LOCK_DSN'] = 'flock://'.sys_get_temp_dir().'/aos-test-locks-'.$_SERVER['TEST_TOKEN'];
}

// The compiled game data is named after its JSON, not after the PHP that builds it, so each run starts without
// the last run's. The mark reaches every process the run starts: only the first one empties the shared folder.
if (false === getenv('AOS_TEST_DATA_CLEARED')) {
    // Symfony's Process passes on only what $_SERVER holds as well.
    putenv('AOS_TEST_DATA_CLEARED=1');
    $_SERVER['AOS_TEST_DATA_CLEARED'] = '1';
    array_map(unlink(...), glob((new App\Kernel('test', false))->getCacheDir().'/shared-data/*') ?: []);
}

if ($_SERVER['APP_DEBUG']) {
    umask(0000);
}
