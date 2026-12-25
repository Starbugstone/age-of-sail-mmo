<?php

declare(strict_types=1);

namespace App\Tests\PHPStan;

use PhpParser\Node;
use PHPStan\Analyser\Scope;
use PHPStan\Node\MethodCallableNode;
use PHPStan\Node\StaticMethodCallableNode;
use PHPStan\Rules\IdentifierRuleError;
use PHPStan\Rules\Rule;
use PHPStan\Rules\RuleErrorBuilder;

/**
 * No first-class callable of a method in App\. On PHP 8.3 with OPcache's function JIT, such a method can crash
 * the worker while it holds a transaction (php/php-src#26124, JsonTest). PR #67 replaced some and left
 * ten, and ten more were added in the next week. Remove this rule once the host runs PHP 8.4.
 *
 * PHPStan gives $object->method(...) and Class::method(...) as two kinds of node, so the rule is registered twice.
 *
 * @template T of MethodCallableNode|StaticMethodCallableNode
 *
 * @implements Rule<T>
 */
final class MethodCallableRule implements Rule
{
    /** @param class-string<T> $node */
    public function __construct(private readonly string $node)
    {
    }

    public function getNodeType(): string
    {
        return $this->node;
    }

    /** @return list<IdentifierRuleError> */
    public function processNode(Node $node, Scope $scope): array
    {
        $namespace = $scope->getNamespace() ?? '';
        if (!str_starts_with($namespace.'\\', 'App\\') || str_starts_with($namespace.'\\', 'App\\Tests\\')) {
            return [];
        }
        $name = $node->getName();
        $method = $name instanceof Node\Identifier ? $name->name : 'method';

        return [RuleErrorBuilder::message("Write fn (\$x) => …$method(\$x) instead of $method(...): a method called through (...) can crash PHP 8.3 (php/php-src#26124).")
            ->identifier('maestrale.methodCallable')->build()];
    }
}
