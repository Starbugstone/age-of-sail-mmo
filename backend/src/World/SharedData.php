<?php

declare(strict_types=1);

namespace App\World;

/**
 * The definitions in shared/data, decoded. Every request needs a dozen of these files, so the web
 * server keeps each one as a PHP array file that OPcache holds in shared memory: a later request
 * neither decodes nor copies it. A changed source file gets a new name, and a failed write only
 * costs the decoding. Without a directory (command line, dev, tests without OPcache) nothing is written.
 */
final class SharedData
{
    private static ?string $dir = null;

    private function __construct()
    {
    }

    /** Kernel::boot() names the directory; null decodes the sources every time. */
    public static function compileInto(?string $dir): void
    {
        self::$dir = $dir;
    }

    /** @return array<array-key, mixed> the caller states the file's own shape */
    public static function json(string $path): array
    {
        return self::compiled('json', [$path], static function () use ($path): array {
            $data = json_decode(self::text($path), true, 64, \JSON_THROW_ON_ERROR);

            return \is_array($data) ? $data : throw new \RuntimeException(\sprintf('Shared data file "%s" is not a JSON object or list.', $path));
        });
    }

    public static function text(string $path): string
    {
        $raw = @file_get_contents($path);

        return false === $raw ? throw new \RuntimeException(\sprintf('Cannot read shared data file "%s".', $path)) : $raw;
    }

    /**
     * The checked or indexed form of some shared files. $build must depend on those files only and
     * return plain arrays and scalars; $name names the form, so change it when the form changes.
     *
     * @template T of array<array-key, mixed>
     *
     * @param list<string> $paths
     * @param \Closure():T $build
     *
     * @return T
     */
    public static function compiled(string $name, array $paths, \Closure $build): array
    {
        if (null === self::$dir) {
            return $build();
        }
        $key = $name;
        foreach ($paths as $path) {
            $key .= '|'.$path.'|'.(string) @filemtime($path).'|'.(string) @filesize($path);
        }
        $file = self::$dir.'/'.$name.'-'.md5($key).'.php';
        $data = @include $file;
        if (\is_array($data)) {
            /** @var T */
            return $data;
        }
        $data = $build();
        self::write($file, '<?php return '.var_export($data, true).';');

        return $data;
    }

    private static function write(string $file, string $code): void
    {
        $dir = \dirname($file);
        if (!is_dir($dir) && !@mkdir($dir, 0o700, true) && !is_dir($dir)) {
            return;
        }
        // Written aside and renamed, so another request never includes half a file.
        $part = @tempnam($dir, 'part');
        if (false === $part) {
            return;
        }
        if (\strlen($code) !== @file_put_contents($part, $code) || !@rename($part, $file)) {
            @unlink($part);
        }
    }
}
