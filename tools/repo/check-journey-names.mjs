#!/usr/bin/env node
// Fails when a browser journey looks for a button, label or test id that the game no longer writes.
// Most journeys run only when someone asks for them, so a renamed control used to stay unnoticed
// for days, and an assertion that a missing name is absent passes for ever.
//
//   node tools/repo/check-journey-names.mjs [checkout]
//
// It reads text, not behaviour: the name must be written somewhere in the game, its shared data or
// the server, whole or as a template with values in it. A test id must be a test id of the game,
// because Playwright compares it whole. A name that only exists at run time gets a
// comment on its line: `// run-time name: <where it comes from>`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const root = resolve(process.argv[2] ?? here);
const load = createRequire(join(here, 'frontend/package.json'));
const ts = load('typescript');
const vue = load('@vue/compiler-dom');

const VALUE = '\0';
/** A child element inside a text, such as the hidden key of `Help <kbd>?</kbd>`. A browser may leave it out of the name. */
const CHILD = '\x01';
const EXCEPTION = /\/\/ run-time name: \S+/;
/** Every text of the game in its own case: Playwright compares an exact name with its case. */
const spelled = new Set();
/** The texts that are whole without a value: "Help", but not "Hail " from 'Hail ' + name. */
const spelledWhole = new Set();

const spaced = (text) => text.replace(/\s+/g, ' ').trim();
const flat = (text) => spaced(text).toLowerCase();
function write(text) {
  if (!text.replaceAll(VALUE, '').replaceAll(CHILD, '').trim()) return;
  spelled.add(spaced(text.replaceAll(CHILD, VALUE)));
  if (!text.includes(VALUE)) spelledWhole.add(spaced(text.replaceAll(CHILD, '')));
}
const testIds = new Set();
function writeTestId(text) {
  if (text.replaceAll(VALUE, '').trim()) testIds.add(text);
}

function files(dir, wanted) {
  const at = join(root, dir);
  if (!existsSync(at)) return [];
  return readdirSync(at, { recursive: true })
    .map((name) => name.replaceAll(sep, '/'))
    .filter((name) => wanted.test(name) && !/(^|\/)(node_modules|dist)\//.test(name))
    .map((name) => join(at, name));
}
const read = (file) => readFileSync(file, 'utf8');

const parse = (code, file = 'x.ts') => ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const isSum = (node) => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;

/** Every text an expression can give: `Dock at ${name}` and 'Dock at ' + name read "Dock at " and a value. */
function textsOf(node) {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return textsOf(node.expression);
  if (ts.isConditionalExpression(node)) return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)];
  if (isSum(node)) return joined(textsOf(node.left), textsOf(node.right));
  if (ts.isTemplateExpression(node))
    return node.templateSpans.reduce(
      (texts, span) => joined(joined(texts, textsOf(span.expression)), [span.literal.text]),
      [node.head.text],
    );
  return [VALUE];
}
const joined = (starts, ends) => starts.flatMap((start) => ends.map((end) => start + end)).slice(0, 32);

const isTestIdSlot = (node) =>
  (ts.isPropertyAccessExpression(node) && node.name.text === 'testid') ||
  (ts.isStringLiteralLike(node) && node.text === 'data-testid');

/** `el.dataset.testid = …`, `{ 'data-testid': … }` and `setAttribute('data-testid', …)`. */
function testIdIn(node) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
    return isTestIdSlot(node.left) ? node.right : undefined;
  if (ts.isPropertyAssignment(node)) return isTestIdSlot(node.name) ? node.initializer : undefined;
  if (ts.isCallExpression(node) && node.arguments.length === 2)
    return isTestIdSlot(node.arguments[0]) ? node.arguments[1] : undefined;
  return undefined;
}

function readCode(source) {
  const visit = (node) => {
    const id = testIdIn(node);
    if (id) textsOf(id).forEach(writeTestId);
    if (ts.isStringLiteralLike(node)) write(node.text);
    else if (ts.isTemplateExpression(node) || isSum(node)) {
      textsOf(node).forEach(write);
      visitPieces(node);
    } else ts.forEachChild(node, visit);
  };
  /** The strings in 'Hail ' + name are no texts of their own: textsOf() has them as part of the whole. */
  const visitPieces = (node) => {
    if (ts.isStringLiteralLike(node)) return;
    if (isSum(node)) [node.left, node.right].forEach(visitPieces);
    else if (ts.isTemplateExpression(node)) node.templateSpans.forEach((span) => visitPieces(span.expression));
    else if (ts.isParenthesizedExpression(node)) visitPieces(node.expression);
    else if (ts.isConditionalExpression(node)) {
      visit(node.condition);
      [node.whenTrue, node.whenFalse].forEach(visitPieces);
    } else visit(node);
  };
  visit(source);
}

const ELEMENT = 1;
const TEXT = 2;
const INTERPOLATION = 5;
const ATTRIBUTE = 6;
const DIRECTIVE = 7;

function readTemplate(nodes) {
  let lines = [''];
  for (const node of nodes) {
    if (node.type === TEXT) lines = joined(lines, [node.content]);
    else if (node.type === INTERPOLATION) {
      const code = parse(`(${node.content.content})`);
      const value = code.statements[0]?.expression;
      lines = joined(lines, value ? textsOf(value) : [VALUE]);
      readCode(code);
    } else if (node.type === ELEMENT) {
      lines = joined(lines, [CHILD]);
      for (const prop of node.props) {
        if (prop.type === ATTRIBUTE && prop.value) {
          write(prop.value.content);
          if (prop.name === 'data-testid') writeTestId(prop.value.content);
        } else if (prop.type === DIRECTIVE && prop.exp) {
          const code = parse(`(${prop.exp.content})`);
          readCode(code);
          const value = code.statements[0]?.expression;
          if (prop.arg?.content === 'data-testid' && value) textsOf(value).forEach(writeTestId);
        }
      }
      readTemplate(node.children);
    }
  }
  lines.forEach(write);
}

function readVue(file) {
  for (const block of vue.parse(read(file), { parseMode: 'sfc' }).children) {
    if (block.tag === 'template') readTemplate(block.children);
    else if (block.tag === 'script') readCode(parse(block.children.map((child) => child.content).join('')));
  }
}

function readData(value) {
  if (typeof value === 'string') write(value);
  else if (value && typeof value === 'object')
    for (const [key, inner] of Object.entries(value)) {
      write(key);
      readData(inner);
    }
}

const phpString = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
function readPhpStrings(code) {
  for (const [, single, double] of code.matchAll(phpString))
    write((single ?? double).replace(/\\(['"])/g, '$1').replace(/%[a-z\d.]+|\{\$[^}]*\}/g, VALUE));
}

for (const dir of ['frontend/apps', 'frontend/packages']) {
  for (const file of files(dir, /(^|\/)src\/.*\.(vue|ts)$/)) {
    if (file.endsWith('.test.ts')) continue;
    if (file.endsWith('.vue')) readVue(file);
    else readCode(parse(read(file)));
  }
}
for (const file of files('shared', /\.json$/)) readData(JSON.parse(read(file)));
for (const file of files('backend/src', /\.php$/)) readPhpStrings(read(file));
for (const file of files('backend/public', /\.js$/)) readCode(parse(read(file)));
const pages = [...files('backend/templates', /\.twig$/), ...files('frontend/apps', /^[^/]+\/index\.html$/)];
for (const file of pages) {
  const page = read(file);
  readPhpStrings(page);
  for (const line of page.replace(/\{%.*?%\}|<[^>]*>/gs, '\n').split('\n')) write(line.replace(/\{\{.*?\}\}/g, VALUE));
}

const written = new Set([...spelled].map((line) => line.toLowerCase()));
const wholeSet = new Set([...written].filter((line) => !line.includes(VALUE)));
const everything = [...written].join('\n');
const letters = (line) => line.replaceAll(VALUE, '').match(/\p{L}/gu)?.length ?? 0;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const templatesOf = (lines) =>
  [...lines]
    .filter((line) => line.includes(VALUE))
    .map((line) => ({
      given: letters(line),
      joins: /\s|^\p{L}{3}/u.test(line),
      pieces: line.split(VALUE),
      // The shortest and the longest first values: "{buy} {120} {olive oil} for {216.00} silver".
      shapes: ['(.*?)', '(.*)'].map((value) => new RegExp(`^${line.split(VALUE).map(escape).join(value)}$`, 'u')),
    }));
const templates = templatesOf(written);
const spelledTemplates = templatesOf(spelled);

/**
 * A template proves a name when it gives half of its letters. One that only joins values, such as
 * "{coat} · {colour}", proves it when each value is a number or is written somewhere too.
 */
function isWritten(name, depth = 0) {
  const line = flat(name);
  if (depth === 0 ? everything.includes(line) : wholeSet.has(line) || /^[\d\s.,:%+-]*$/.test(line)) return true;
  return fitsTemplate(templates, line, depth);
}
/** The words around the values keep their case. The values do not: some are lowered or capitalised at run time. */
const isSpelled = (name) => spelledWhole.has(spaced(name)) || fitsTemplate(spelledTemplates, spaced(name), 1);

function fitsTemplate(among, line, depth) {
  return among.some(({ given, joins, pieces, shapes }) => {
    if (!pieces.every((piece) => line.includes(piece))) return false;
    if (given * 2 < letters(line) && (!joins || depth === 2)) return false;
    return shapes.some((shape) => {
      const values = shape.exec(line)?.slice(1);
      return values && (given * 2 >= letters(line) || values.every((value) => isWritten(value, depth + 1)));
    });
  });
}

const testIdShapes = [...testIds].map((id) => new RegExp(`^${id.split(VALUE).map(escape).join('.+')}$`, 'u'));
const isTestId = (id) => testIdShapes.some((shape) => shape.test(id));

const LOOKUPS = new Set([
  'getByText',
  'getByLabel',
  'getByPlaceholder',
  'getByTitle',
  'getByAltText',
]);

const SELECTOR = /\[data-testid=["']?([\w-]+)["']?\]/g;

const option = (options, wanted) =>
  options && ts.isObjectLiteralExpression(options)
    ? options.properties.find((p) => ts.isPropertyAssignment(p) && p.name.text === wanted)?.initializer
    : undefined;

/** The names that a node of a journey looks for, each with the answer to "does the game write it?". */
function lookupsIn(node) {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node))
    return [...node.getText().matchAll(SELECTOR)].map(([, id]) => ({ name: id, found: isTestId(id) }));
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return [];
  const method = node.expression.name.text;
  const [first, options] = node.arguments;
  const text = ['filter', 'locator'].includes(method) ? option(node.arguments.at(-1), 'hasText') : undefined;
  if (text && ts.isStringLiteralLike(text)) return [{ name: text.text, at: text, found: isWritten(text.text) }];
  const name = method === 'getByRole' ? option(options, 'name') : first;
  if (!name || !ts.isStringLiteralLike(name)) return [];
  if (method === 'getByTestId') return [{ name: name.text, at: name, found: isTestId(name.text) }];
  if (method !== 'getByRole' && !LOOKUPS.has(method)) return [];
  const exact = option(options, 'exact')?.kind === ts.SyntaxKind.TrueKeyword;
  return [{ name: name.text, at: name, found: exact ? isSpelled(name.text) : isWritten(name.text) }];
}

let checked = 0;
const problems = [];
for (const file of files('frontend/e2e', /\.ts$/)) {
  const code = read(file);
  const lines = code.split('\n');
  const source = parse(code, file);
  const visit = (node) => {
    for (const { name, at = node, found } of lookupsIn(node)) {
      checked += 1;
      const line = source.getLineAndCharacterOfPosition(at.getStart()).line;
      if (!found && !EXCEPTION.test(lines[line])) problems.push(`${relative(root, file)}:${line + 1}: '${name}'`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

if (checked === 0) {
  console.error('check-journey-names: found no names to check. Did frontend/e2e move?');
  process.exit(1);
}
if (problems.length) {
  console.error('These journeys look for names that the game does not write:');
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('Use the new name, or remove the step if the control is gone.');
  console.error('If the name only exists at run time, end its own line with: // run-time name: <where it comes from>');
  process.exit(1);
}
console.log(`check-journey-names: ${checked} names, all written in the game`);
