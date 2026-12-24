#!/usr/bin/env node
// Fails when a browser journey looks for a button, label or test id that the game no longer writes.
// Most journeys run only when someone asks for them, so a renamed control used to stay unnoticed
// for days, and an assertion that a missing name is absent passes for ever.
//
//   node tools/repo/check-journey-names.mjs [checkout]
//
// It reads text, not behaviour: the name must be written somewhere in the game, its shared data or
// the server, whole or as a template with values in it. A name that only exists at run time gets a
// comment on its line: `// run-time name: <where it comes from>`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const root = resolve(process.argv[2] ?? here);
const load = createRequire(join(here, 'frontend/package.json'));
const ts = load('typescript');
const vue = load('@vue/compiler-dom');

const VALUE = '\0';
const EXCEPTION = /\/\/ run-time name: \S+/;
const written = new Set();

const flat = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();
function write(text) {
  const line = flat(text);
  if (line.replaceAll(VALUE, '').trim()) written.add(line);
}

function files(dir, wanted) {
  const at = join(root, dir);
  if (!existsSync(at)) return [];
  return readdirSync(at, { recursive: true })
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

function readCode(source) {
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) || isSum(node))
      textsOf(node).forEach(write);
    ts.forEachChild(node, visit);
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
      lines = joined(lines, [VALUE]);
      for (const prop of node.props) {
        if (prop.type === ATTRIBUTE && prop.value) write(prop.value.content);
        else if (prop.type === DIRECTIVE && prop.exp) readCode(parse(`(${prop.exp.content})`));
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
for (const file of files('backend/templates', /\.twig$/)) {
  const page = read(file);
  readPhpStrings(page);
  for (const line of page.replace(/\{%.*?%\}|<[^>]*>/gs, '\n').split('\n')) write(line.replace(/\{\{.*?\}\}/g, VALUE));
}

const wholeSet = new Set([...written].filter((line) => !line.includes(VALUE)));
const everything = [...written].join('\n');
const letters = (line) => line.replaceAll(VALUE, '').match(/\p{L}/gu)?.length ?? 0;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const templates = [...written]
  .filter((line) => line.includes(VALUE) && line.replaceAll(VALUE, '').trim())
  .map((line) => ({
    given: letters(line),
    joins: /\s|^\p{L}{3}/u.test(line),
    pieces: line.split(VALUE),
    // The shortest and the longest first values: "{buy} {120} {olive oil} for {216.00} silver".
    shapes: ['(.*?)', '(.*)'].map((value) => new RegExp(`^${line.split(VALUE).map(escape).join(value)}$`, 'u')),
  }));

/**
 * A template proves a name when it gives half of its letters. One that only joins values, such as
 * "{coat} · {colour}", proves it when each value is a number or is written somewhere too.
 */
function isWritten(name, depth = 0) {
  const line = flat(name);
  if (depth === 0 ? everything.includes(line) : wholeSet.has(line) || /^[\d\s.,:%+-]*$/.test(line)) return true;
  return templates.some(({ given, joins, pieces, shapes }) => {
    if (!pieces.every((piece) => line.includes(piece))) return false;
    if (given * 2 < letters(line) && (!joins || depth === 2)) return false;
    return shapes.some((shape) => {
      const values = shape.exec(line)?.slice(1);
      return values && (given * 2 >= letters(line) || values.every((value) => isWritten(value, depth + 1)));
    });
  });
}

const LOOKUPS = new Set([
  'getByTestId',
  'getByText',
  'getByLabel',
  'getByPlaceholder',
  'getByTitle',
  'getByAltText',
]);

/** The names a call looks for, as string nodes. */
function namesIn(call) {
  if (!ts.isPropertyAccessExpression(call.expression)) return [];
  const method = call.expression.name.text;
  const [first, options] = call.arguments;
  if (LOOKUPS.has(method)) return first && ts.isStringLiteralLike(first) ? [first] : [];
  if (method !== 'getByRole' || !options || !ts.isObjectLiteralExpression(options)) return [];
  return options.properties
    .filter((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'name' && ts.isStringLiteralLike(p.initializer))
    .map((p) => p.initializer);
}

let checked = 0;
const problems = [];
for (const file of files('frontend/e2e', /\.ts$/)) {
  const code = read(file);
  const lines = code.split('\n');
  const source = parse(code, file);
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      for (const name of namesIn(node)) {
        checked += 1;
        const line = source.getLineAndCharacterOfPosition(name.getStart()).line;
        if (!isWritten(name.text) && !EXCEPTION.test(lines[line]))
          problems.push(`${relative(root, file)}:${line + 1}: '${name.text}'`);
      }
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
  console.error('These journeys look for names that the game does not write. Use the new name, or remove the step:');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(`check-journey-names: ${checked} names, all written in the game`);
