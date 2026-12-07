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

export default {
  meta: { name: 'aos' },
  rules: { 'no-cross-package-relative': noCrossPackageRelative },
};
