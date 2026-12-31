// Not from Gate: this repo's own tests of what happens when the guard can't judge a change.

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Git } from './git.ts';
import { type Api, judge } from './pull-request.ts';

const workflow = readFileSync(
  join(import.meta.dirname, '../.github/workflows/gate-guard.yml'),
  'utf8',
);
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
  const config = { protected: [], tests: [], agents: [] };
  const verdict = judge(1, { api, git, config, runUrl: 'https://example.com' });
  await expect(verdict).rejects.toThrow(`git ${broken} failed`);
  expect(posts).toEqual([]);
});
