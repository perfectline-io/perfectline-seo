// Not from Gate: tests of this repo's settings, and of what happens when the guard can't judge a change.

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import testConfig from '../vitest.config.ts';
import { compare } from './compare.ts';
import type { Git } from './git.ts';
import { type Api, judge } from './pull-request.ts';
import { parseSettings } from './settings.ts';

const fromRoot = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');
const config = parseSettings(fromRoot('guard.config.json'));
const workflow = fromRoot('.github/workflows/gate-guard.yml');
const lastStep = workflow.slice(workflow.lastIndexOf('\n      - '));
const script = lastStep.split('run: |\n')[1]?.replace(/^ {10}/gm, '') ?? '';
let folder: string;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'no-verdict-'));
  // Stands in for GitHub's command: notes each call, and knows the commit of pull request 7 only.
  writeFileSync(
    join(folder, 'gh'),
    `#!/usr/bin/env bash
echo "$*" >> "$CALLS"
case "$*" in
  *pulls/7*) echo from-the-api ;;
  *pulls/*) exit 1 ;;
esac
`,
  );
  chmodSync(join(folder, 'gh'), 0o755);
});
beforeEach(() => writeFileSync(join(folder, 'calls'), ''));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function runLastStep(head: string, number: string) {
  const { status } = spawnSync('bash', ['-e', '-c', script], {
    env: {
      PATH: `${folder}:${process.env.PATH}`,
      CALLS: join(folder, 'calls'),
      GH_REPO: 'o/r',
      HEAD: head,
      NUMBER: number,
      RUN_URL: 'https://example.com/run',
    },
  });
  const calls = readFileSync(join(folder, 'calls'), 'utf8').trim().split('\n');
  return { status, calls };
}

const red = (commit: string) =>
  `api --silent repos/o/r/statuses/${commit} -f state=error -f context=Gate guard -f description=Couldn't compare the checks. See Details, then run the job again. -f target_url=https://example.com/run`;

it.each([
  '.npmrc',
  'npm-shrinkwrap.json',
  '.gitleaks.toml',
  '.github/workflows/ci.yml',
  'lefthook.yml',
  'scripts/hooks/check-secrets.sh',
  'scripts/prove.sh',
  'guard.config.json',
])('asks a person about a change to %s', (path) => {
  expect(compare([{ path, before: 'a', after: 'b' }], config)).toMatchObject([
    { rule: 'gate-changed', path },
  ]);
});

// Changes that the guard finds nothing in by itself, so only `protected` stops them.
it.each([
  ['biome.json', '{}', '{ "javascript": { "linter": { "enabled": false } } }'],
  ['tsconfig.json', '{}', '{ "compilerOptions": { "incremental": true } }'],
  ['tsconfig.build.json', '{}', '{ "compilerOptions": { "incremental": true } }'],
  ['.nvmrc', '24', '26'],
  ['.gitattributes', '', 'src/main.ts working-tree-encoding=ISO-8859-1'],
  ['src/.gitattributes', null, 'main.ts working-tree-encoding=ISO-8859-1'],
])('asks a person about any change to %s', (path, before, after) => {
  expect(compare([{ path, before, after }], { ...config, protected: [] })).toEqual([]);
  expect(compare([{ path, before, after }], config)).toMatchObject([
    { rule: 'gate-changed', path },
  ]);
});

it.each(['src/a.test.ts', 'guard/a.test.ts', 'scripts/a.test.ts'])('asks when %s goes', (path) => {
  const before = "it('adds', () => { expect(add(1, 2)).toBe(3); });";
  const rules = compare([{ path, before, after: null }], config).map(({ rule }) => rule);
  expect(rules).toContain('test-removed');
});

it('asks nobody about new code, a new test and the README', () => {
  const test = "it('adds', () => { expect(add(1, 2)).toBe(3); });";
  const files = [
    { path: 'src/a.ts', before: 'export const a = 1;', after: 'export const a = 2;' },
    { path: 'src/a.test.ts', before: null, after: test },
    { path: 'README.md', before: 'a', after: 'b' },
  ];
  expect(compare(files, config)).toEqual([]);
});

it.each([
  ['a new version', { version: '1.0.1' }],
  ['an updated tool', { devDependencies: { vitest: '5.1.3' } }],
  ['a script with a new name', { scripts: { test: 'vitest run', docs: 'node docs.ts' } }],
])('asks nobody about %s in package.json', (_, change) => {
  const before = {
    version: '1.0.0',
    scripts: { test: 'vitest run' },
    devDependencies: { vitest: '5.1.2' },
  };
  const after = { ...before, ...change };
  const file = {
    path: 'package.json',
    before: JSON.stringify(before),
    after: JSON.stringify(after),
  };
  expect(compare([file], config)).toEqual([]);
});

it('asks nobody about a change to package-lock.json', () => {
  const file = { path: 'package-lock.json', before: '{}', after: '{ "lockfileVersion": 3 }' };
  expect(compare([file], config)).toEqual([]);
});

it('judges with the files of the default branch, never with those of the pull request', () => {
  const refs = [...workflow.matchAll(/^ +ref: (.*)$/gm)].map(([, ref]) => ref);
  expect(refs).toHaveLength(1);
  expect(refs[0]).toMatch(/^\$\{\{ github\.event\.repository\.default_branch \}\}$/);
});

it('installs in CI without running the install scripts of the pull request', () => {
  const installs = fromRoot('.github/workflows/ci.yml').match(/run: npm (?:ci|install).*/g);
  expect(installs).toEqual(['run: npm ci --ignore-scripts']);
});

it('keeps the test runner from loading a PostCSS config', () => {
  expect(testConfig({ mode: 'test', command: 'serve' })).toMatchObject({ css: { postcss: {} } });
});

it('runs the last step whenever an earlier one failed or ran out of time', () => {
  expect(lastStep).toContain('\n        if: failure() || cancelled()\n');
});

it('makes the commit of the pull request red', () => {
  expect(runLastStep('abc', '7')).toEqual({ status: 0, calls: [red('abc')] });
});

it('asks for the commit when a comment started the run', () => {
  expect(runLastStep('', '7')).toEqual({
    status: 0,
    calls: ['api repos/o/r/pulls/7 --jq .head.sha', red('from-the-api')],
  });
});

it('fails, and sets no status, when it cannot find the commit', () => {
  const { status, calls } = runLastStep('', '8');
  expect(status).toBe(1);
  expect(calls).toEqual(['api repos/o/r/pulls/8 --jq .head.sha']);
});

it.each(['fetch', 'merge-base', 'diff'])('gives no verdict when git %s fails', async (broken) => {
  const posts: string[] = [];
  const api: Api = async (method, path) => {
    if (method === 'POST') {
      posts.push(path);
    }
    return { state: 'open', head: { sha: 'abc' }, base: { sha: 'def' } };
  };
  const git: Git = (command) => {
    if (command === broken) {
      throw new Error(`git ${broken} failed`);
    }
    return '';
  };
  const verdict = judge(1, { api, git, config, runUrl: 'https://example.com' });
  await expect(verdict).rejects.toThrow(`git ${broken} failed`);
  expect(posts).toEqual([]);
});
