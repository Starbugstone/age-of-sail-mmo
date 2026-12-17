<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\Json;
use PHPUnit\Framework\TestCase;

final class JsonTest extends TestCase
{
    public function testFloatsReadsNumericLists(): void
    {
        self::assertSame([0.0, 1.5, -2.0], Json::floats([0, 1.5, -2]));
    }

    public function testFloatsRejectsNonNumericItem(): void
    {
        $this->expectException(\UnexpectedValueException::class);
        Json::floats([1.0, '2']);
    }

    /**
     * Regression for php/php-src#26124: on PHP 8.3 with Function JIT on hot counters
     * (opcache.jit=1235), a method called hot through a first-class callable is compiled
     * as a closure and later direct calls corrupt OPcache memory or segfault.
     */
    public function testFloatsThenDirectFloatDoesNotCrashUnderFunctionJit(): void
    {
        if (!\extension_loaded('Zend OPcache')) {
            self::markTestSkipped('Zend OPcache is not loaded.');
        }

        $jsonFile = realpath(__DIR__.'/../../../src/Movement/Json.php');
        self::assertIsString($jsonFile);
        $script = tempnam(sys_get_temp_dir(), 'aos-jit-');
        self::assertIsString($script);

        try {
            $code = \sprintf(
                "<?php\nrequire %s;\nApp\\Movement\\Json::floats(array_fill(0, 200, 1.5));\nfor (\$i = 0; \$i < 60; ++\$i) {\n    App\\Movement\\Json::float(1.5);\n}\necho \"ok\\n\";\n",
                var_export($jsonFile, true),
            );
            file_put_contents($script, $code);

            $descriptors = [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']];
            $proc = proc_open([
                \PHP_BINARY,
                '-d', 'opcache.enable=1',
                '-d', 'opcache.enable_cli=1',
                '-d', 'opcache.jit=1235',
                '-d', 'opcache.jit_buffer_size=16M',
                '-d', 'opcache.file_update_protection=0',
                $script,
            ], $descriptors, $pipes);
            self::assertIsResource($proc);
            fclose($pipes[0]);
            $stdout = stream_get_contents($pipes[1]);
            $stderr = stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            $status = proc_close($proc);

            self::assertSame(0, $status, 'Subprocess failed under opcache.jit=1235: '.$stderr);
            self::assertSame("ok\n", $stdout);
        } finally {
            @unlink($script);
        }
    }
}
