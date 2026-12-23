<?php

declare(strict_types=1);

namespace App\Tests\PHPStan;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Chart\ChartPinRefusal;
use App\Http\CaptainPin;
use App\Market\MarketRefusal;
use App\Movement\MovementException;
use PhpParser\Node;
use PhpParser\Node\Expr;
use PhpParser\Node\Expr\BinaryOp\Coalesce;
use PhpParser\Node\Stmt\Catch_;
use PHPStan\Analyser\Scope;
use PHPStan\Rules\IdentifierRuleError;
use PHPStan\Rules\Rule;
use PHPStan\Rules\RuleErrorBuilder;
use PHPStan\Type\ObjectType;

/**
 * API controllers ask CaptainPin for the request's captain and let ApiExceptionListener answer refusals.
 * Six controllers carried their own copy of both before PR #82, and two more were written after it.
 *
 * @implements Rule<Node>
 */
final class CaptainRequestRule implements Rule
{
    private const ANSWERED = [CaptainRefusal::class, ChartPinRefusal::class, MarketRefusal::class, MovementException::class];

    public function getNodeType(): string
    {
        return Node::class;
    }

    /** @return list<IdentifierRuleError> */
    public function processNode(Node $node, Scope $scope): array
    {
        if (!str_starts_with($scope->getNamespace() ?? '', 'App\\Controller\\Api')) {
            return [];
        }
        if ($node instanceof Coalesce && self::calls($node->left, CaptainPin::class, 'fromRequest', $scope)) {
            $fallback = $node->right instanceof Coalesce ? $node->right->left : $node->right;
            if (self::calls($fallback, CaptainStore::class, 'activeId', $scope)) {
                return [self::error('Use CaptainPin::current(), or required() to refuse an account without a captain, instead of fromRequest() ?? activeId().', 'captainPin')];
            }
        }
        if ($node instanceof Catch_) {
            foreach ($node->types as $type) {
                if (\in_array($type->toString(), self::ANSWERED, true)) {
                    return [self::error('Do not catch '.$type->getLast().' in an API controller: ApiExceptionListener answers it with the same JSON error.', 'refusal')];
                }
            }
        }

        return [];
    }

    private static function calls(Expr $expr, string $class, string $method, Scope $scope): bool
    {
        return $expr instanceof Expr\MethodCall && $expr->name instanceof Node\Identifier && $expr->name->name === $method
            && (new ObjectType($class))->isSuperTypeOf($scope->getType($expr->var))->yes();
    }

    private static function error(string $message, string $identifier): IdentifierRuleError
    {
        return RuleErrorBuilder::message($message)->identifier('maestrale.'.$identifier)->build();
    }
}
