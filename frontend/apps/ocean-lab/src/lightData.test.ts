import { expect, it } from 'vitest';

const sources = import.meta.glob<string>(
  ['./**/*.{ts,vue}', '../../../packages/*/src/**/*.{ts,vue}', '!**/*.test.ts'],
  { query: '?raw', import: 'default', eager: true },
);
/** What `laterTexts` in vite.config.ts takes out of these files. The notes go from every file. */
const taken: Readonly<Record<string, string>> = {
  'world/mediterranean/points-of-interest': 'blurb|accuracy|source|lat|lon',
  'captain/log': 'story',
};

// The types and the unit tests still see these fields: only the running game would miss them.
it('no game code reads a field that the build leaves out of the shared data', () => {
  let imports = 0;
  const readers = Object.entries(sources).flatMap(([file, code]) =>
    [...code.matchAll(/^import ([^;]+?) from '@shared\/data\/(.+?)\.json'/gm)].flatMap(([, names, data]) => {
      imports++;
      const note = '(?:note|about)\\b';
      const found = names!.startsWith('{')
        ? [`^import \\{[^}]*\\b${note}[^}]*\\} from '@shared/data/${data}`]
        : [`\\b${names}\\.${note}`, `\\b${note}[^{}]*\\} = ${names}\\b`];
      if (data! in taken) found.push(`[.{,] ?(?:${taken[data!]})\\b`);
      return found.some((field) => RegExp(field, 'm').test(code)) ? file + ' reads ' + data : [];
    }),
  );
  expect(imports).toBeGreaterThan(50);
  expect(readers).toEqual([]);
});
