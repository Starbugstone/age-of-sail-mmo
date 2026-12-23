<?php

declare(strict_types=1);

namespace App\Tests;

use PHPUnit\Framework\Assert;
use Symfony\Component\Process\Process;

/** Release independent test kernels together, after each reaches the same process barrier. */
final class ParallelWorkers
{
    /** @param list<list<string>> $args
     * @return list<string> output after the barrier, in spawn order
     */
    public static function run(string $script, array $args): array
    {
        $workers = $answers = [];
        $barrier = tmpfile();
        Assert::assertIsResource($barrier);
        $file = stream_get_meta_data($barrier)['uri'] ?? throw new \LogicException('The process barrier needs a file.');
        Assert::assertTrue(flock($barrier, LOCK_EX));
        try {
            foreach ($args as $job) {
                $workers[] = $worker = new Process([PHP_BINARY, __DIR__.'/'.$script, ...$job, $file]);
                $worker->setTimeout(15);
                $worker->start();
            }
            foreach ($workers as $worker) {
                while ($worker->isRunning() && !str_contains($worker->getOutput(), "ready\n")) {
                    $worker->checkTimeout();
                    usleep(1000);
                }
                Assert::assertStringContainsString("ready\n", $worker->getOutput(), $worker->getErrorOutput());
            }
            Assert::assertTrue(flock($barrier, LOCK_UN));
            foreach ($workers as $worker) {
                Assert::assertSame(0, $worker->wait(), $worker->getErrorOutput().$worker->getOutput());
                $answers[] = trim(explode("ready\n", $worker->getOutput(), 2)[1]);
            }

            return $answers;
        } finally {
            foreach ($workers as $worker) {
                $worker->stop(0);
            }
            fclose($barrier);
        }
    }
}
