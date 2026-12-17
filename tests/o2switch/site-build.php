<?php
/**
 * Builds a committed revision with the real controller and the settings docs/deployment.md
 * gives the host, prepares it (production .env.local, migrations, cache) and serves the
 * release with PHP's built-in server to check the readiness contract and the main pages.
 *
 * Needs PHP with pdo_mysql, Composer, Node 24/npm and Git on PATH, plus a disposable database:
 *   HOSTING_TEST_DATABASE_URL=mysql://user:pass@host:3306/db php tests/o2switch/site-build.php [SOURCE_REPO]
 * `make deploy-test` runs it in Docker; CI runs it on the runner.
 */
declare(strict_types=1);
require __DIR__.'/../../scripts/o2switch/deploy.php';

class SiteBuild extends HostingDeployer
{
    public function exercise(string $sha, string $id): void
    {
        $this->build($sha, $id);
        $this->prepare($id);
    }
}

function fail(string $message): never
{
    throw new RuntimeException($message);
}

function request(string $url, array $options = []): array
{
    $context = stream_context_create(['http' => $options + ['ignore_errors' => true, 'follow_location' => 0, 'timeout' => 10]]);
    $http_response_header = [];
    error_clear_last();
    $body = @file_get_contents($url, false, $context);
    $error = $body === false ? (error_get_last()['message'] ?? null) : null;
    preg_match('~^HTTP/\S+ (\d{3})~', $http_response_header[0] ?? '', $m);

    return ['status' => (int) ($m[1] ?? 0), 'body' => (string) $body, 'headers' => $http_response_header, 'error' => $error];
}

function guestJoin(string $base): void
{
    $headers = ['Content-Type: application/json', 'Origin: '.$base];
    $guest = request("$base/api/v1/auth/guest", ['method' => 'POST', 'header' => $headers, 'content' => '{}']);
    $guest['status'] === 201 || fail('Guest session returned HTTP '.$guest['status'].($guest['error'] ? ' ('.$guest['error'].')' : ''));
    preg_match('/^Set-Cookie: (AOSSESSID=[^;\r\n]+)/mi', implode("\n", $guest['headers']), $cookie)
        || fail('Guest session cookie missing.');
    $join = request("$base/api/v1/movement/join", [
        'method' => 'POST',
        'header' => [...$headers, 'Cookie: '.$cookie[1]],
        'content' => json_encode(['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']),
    ]);
    $join['status'] === 200 || fail('Guest join returned HTTP '.$join['status'].($join['error'] ? ' ('.$join['error'].')' : ''));
    $plan = json_decode($join['body'], true, flags: JSON_THROW_ON_ERROR)['plan'] ?? null;
    ($plan['sceneId'] ?? null) === 'sea:mediterranean' || fail('Missing Mediterranean movement plan.');
}

umask(0027); // deploy.php's own entry point sets this.
$databaseUrl = getenv('HOSTING_TEST_DATABASE_URL') ?: fail('Set HOSTING_TEST_DATABASE_URL to a disposable database.');
$source = realpath($argv[1] ?? __DIR__.'/../..') ?: fail('Source repository not found.');
$sha = trim((string) shell_exec('git -C '.escapeshellarg($source).' rev-parse HEAD'));
preg_match('/^[a-f0-9]{40}$/D', $sha) || fail('The source must be a Git checkout with a commit.');
$which = static fn (string $bin): string => realpath(trim((string) shell_exec('command -v '.escapeshellarg($bin)))) ?: fail("$bin not found on PATH.");

$root = sys_get_temp_dir().'/aos-site-build-'.bin2hex(random_bytes(6));
mkdir($root, 0700);
$id = $sha.'-'.gmdate('YmdHis').'-'.bin2hex(random_bytes(4));
$config = [
    'root' => $root, 'repository_path' => $source, 'github_repository' => 'Starbugstone/age-of-sail-mmo',
    'branch' => 'main', 'workflow' => 'ci.yml', 'token_file' => "$root/shared/github-token",
    'php_bin' => PHP_BINARY, 'composer_bin' => $which('composer'), 'node_bin_dir' => dirname($which('node')),
    'url' => 'https://aos.example.test', 'keep_releases' => 3,
    'profile' => 'symfony-vite', 'backend_dir' => 'backend', 'frontend_dir' => 'frontend',
    'frontend_output' => 'apps/ocean-lab/dist', 'health_mode' => 'symfony',
];
$server = null;
try {
    $deployer = new SiteBuild($config);
    file_put_contents("$root/shared/.env.local", implode("\n", [
        'APP_ENV=prod', 'APP_DEBUG=0', 'APP_SECRET='.bin2hex(random_bytes(32)), 'MARKET_EVENT_SEED='.random_int(1, 999_999_999), 'DEFAULT_URI=https://aos.example.test',
        'DATABASE_URL="'.$databaseUrl.'"', 'MAILER_DSN=null://null', '',
    ]));
    chmod("$root/shared/.env.local", 0600);
    $deployer->exercise($sha, $id);

    $release = "$root/releases/$id";
    is_file("$release/vendor/autoload_runtime.php") || fail('Composer did not install the backend.');
    is_dir("$release/vendor/phpunit") && fail('Development packages reached the release.');
    is_link("$release/.env.local") || fail('Production configuration is not linked.');
    str_contains((string) file_get_contents("$release/public/index.html"), '<html') || fail('The client build is missing from public/.');
    str_contains((string) file_get_contents("$release/public/index.html"), '<meta name="aos-build-mode" content="online"')
        || fail('The host must serve the online build (npm run build), not the demo.');
    is_file("$release/public/.htaccess") || fail('public/.htaccess is missing.');
    is_file("$release/public/ui/aos.css") || fail('Backend page assets are missing.');
    trim((string) file_get_contents("$release/public/release.txt")) === $id || fail('Release marker mismatch.');

    $router = "$root/router.php";
    file_put_contents($router, '<?php $p = parse_url($_SERVER["REQUEST_URI"], PHP_URL_PATH);'
        .' if ($p !== "/" && is_file($_SERVER["DOCUMENT_ROOT"].$p)) return false;'
        .' if ($p === "/") { readfile($_SERVER["DOCUMENT_ROOT"]."/index.html"); return true; }'
        .' $_SERVER["SCRIPT_FILENAME"] = $_SERVER["DOCUMENT_ROOT"]."/index.php"; require $_SERVER["SCRIPT_FILENAME"];');
    $env = getenv();
    unset($env['DATABASE_URL'], $env['APP_SECRET'], $env['APP_ENV'], $env['APP_DEBUG']);
    $server = proc_open([PHP_BINARY, '-S', '127.0.0.1:18992', '-t', "$release/public", $router],
        [0 => ['file', '/dev/null', 'r'], 1 => ['file', "$root/server.log", 'a'], 2 => ['file', "$root/server.log", 'a']], $pipes, $release, $env);
    $base = 'http://127.0.0.1:18992';
    for ($i = 0; $i < 50 && request("$base/api/health")['status'] === 0; ++$i) {
        usleep(100000);
    }

    $health = request("$base/api/health");
    $health['status'] === 200 || fail('Health returned HTTP '.$health['status']);
    json_decode($health['body'], true) === ['status' => 'ok'] || fail('Health body must be exactly {"status":"ok"}.');
    in_array('X-Release-Id: '.$id, $health['headers'], true) || fail('X-Release-Id does not name the new release.');
    str_contains(request("$base/")['body'], '<html') || fail('The client page is not served at /.');
    foreach (['maestrale.webp', 'favicon.svg'] as $asset) {
        is_file("$release/public/assets/brand/$asset") || fail("Missing brand asset: $asset");
    }
    $login = request("$base/login");
    ($login['status'] === 200 && str_contains($login['body'], 'Sign in')) || fail('The sign-in page failed.');
    $admin = request("$base/admin");
    ($admin['status'] === 302 && in_array('Location: /login', $admin['headers'], true)) || fail('/admin must redirect to /login.');
    request("$base/api/v1/me")['status'] === 401 || fail('/api/v1/me must require a session.');
    guestJoin($base);

    // This disposable release must fail readiness if the deployer loses its game data.
    rename("$release/var/game-data", "$release/var/missing-data");
    request("$base/api/health")['status'] === 503 || fail('A release without game data passed readiness.');

    echo "Site build passed: Composer (no dev), client build, migrations, production cache, readiness contract, pages, guest join.\n";
} catch (Throwable $e) {
    if (is_resource($server)) {
        $status = proc_get_status($server);
        if (!$status['running']) {
            echo 'Built-in server exited before cleanup: '.json_encode($status)."\n";
        }
    }
    foreach (glob("$root/logs/*.log") ?: [] as $log) {
        echo file_get_contents($log);
    }
    if (is_file("$root/server.log")) {
        echo file_get_contents("$root/server.log");
    }
    throw $e;
} finally {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
    HostingDeployer::removeTree($root);
}
