// Project-specific ESLint rules for the frontend workspace (see docs/quality.md).
import path from 'node:path';

const UNIT_ROOT = /^(.*[\\/](?:packages|apps)[\\/][^\\/]+)(?:[\\/]|$)/;

/** `.../frontend/packages/<name>` or `.../frontend/apps/<name>` containing `file`, or null. */
function unitRoot(file) {
  const match = UNIT_ROOT.exec(path.resolve(file));
  return match ? match[1] : null;
}

/**
 * Relative imports must stay inside the importing package or app. Other packages are reached
 * only through their `@aos/*` name, so each package keeps a single public entry point.
 */
const noCrossPackageRelative = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid relative imports that leave the current package or app folder.' },
    schema: [],
    messages: {
      leaves:
        "'{{source}}' leaves {{unit}}. Import other packages by their @aos/* name; packages never import from apps.",
    },
  },
  create(context) {
    const root = unitRoot(context.filename);
    if (!root) return {};
    const dir = path.dirname(path.resolve(context.filename));

    const check = (node) => {
      const source = node?.type === 'Literal' && typeof node.value === 'string' ? node.value : null;
      if (!source || !source.startsWith('.')) return;
      const target = path.resolve(dir, source);
      if (target !== root && !target.startsWith(root + path.sep)) {
        context.report({ node, messageId: 'leaves', data: { source, unit: path.basename(root) } });
      }
    };

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};

const isProduct = (node, left, right) =>
  node.type === 'BinaryExpression' && node.operator === '*' && left(node.left) && right(node.right);
const isNumber = (value) => (node) => node.type === 'Literal' && node.value === value;

/** The name in `t * t * (3 - 2 * t)`, or null. The product must stand alone, so `smooth(t)` gives the same bits. */
function smoothstepOf(node) {
  if (node.operator !== '*' || node.right.type !== 'BinaryExpression' || node.right.operator !== '-') return null;
  const t = node.right.right.right;
  if (t?.type !== 'Identifier') return null;
  const isT = (n) => n.type === 'Identifier' && n.name === t.name;
  const matches =
    isProduct(node.left, isT, isT) && isNumber(3)(node.right.left) && isProduct(node.right.right, isNumber(2), isT);
  return matches ? t.name : null;
}

/** One smooth step for the whole game: more than twenty files each kept their own (PR #100). */
const sharedEasing = {
  meta: {
    type: 'problem',
    docs: { description: 'Use the smooth step of @aos/contracts instead of writing it out.' },
    schema: [],
    messages: {
      copy:
        "Use smooth({{name}}) from '@aos/contracts', or ramp(from, to, x) for a range. Both hold at 0 and 1, " +
        'so drop the clamp as well.',
    },
  },
  create(context) {
    return {
      BinaryExpression(node) {
        const name = smoothstepOf(node);
        if (name) context.report({ node, messageId: 'copy', data: { name } });
      },
    };
  },
};

/**
 * Server addresses belong to the request helper. Written anywhere else they reach the demo, which has
 * no server, and bring another copy of the request code (PR #82 merged six).
 */
const apiPathOwner = {
  meta: {
    type: 'problem',
    docs: { description: 'Keep /api/ addresses in the request helpers.' },
    schema: [],
    messages: {
      path: "Call the server through apiRequest() in src/apiRequest.ts, which keeps '{{path}}' out of the demo.",
    },
  },
  create(context) {
    const check = (node, text) => {
      if (/^\/api(\/|$)/.test(text)) context.report({ node, messageId: 'path', data: { path: text } });
    };
    return {
      Literal: (node) => check(node, typeof node.value === 'string' ? node.value : ''),
      TemplateLiteral: (node) => check(node, node.quasis[0].value.raw),
    };
  },
};

export default {
  meta: { name: 'aos' },
  rules: {
    'no-cross-package-relative': noCrossPackageRelative,
    'shared-easing': sharedEasing,
    'api-path-owner': apiPathOwner,
  },
};
