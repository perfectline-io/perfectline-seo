// The command line. run() returns what to print and the exit code, so tests need no process.

import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  type Config,
  ConfigError,
  DEFAULTS,
  parseConfig,
  type Severity,
  siteOrigin,
} from './config.ts';
import { buildFolder, loadFolder } from './folder.ts';
import { type Fetch, loadLive } from './live.ts';
import { type Finding, RULES } from './rules.ts';
import { checkSite, type Site } from './site.ts';

export const HELP = `pagetwin gives every page of a built site a Markdown twin, and checks that both say the same.

  pagetwin build FOLDER   write what is missing (Markdown, llms.txt, llms-full.txt,
                          sitemap.xml, robots.txt), then check the folder
  pagetwin check FOLDER   check a build folder, change nothing
  pagetwin check URL      check a live site: its files and the pages in its sitemap

  --site URL      the site's address (default: the home page's canonical link)
  --config FILE   settings (default: pagetwin.config.json, if it is there)
  --max N         pages to read on a live site (default 20)
  --strict        warnings fail too
  --json          the result as JSON
  --help

Exit codes: 0 fine, 1 problems found, 2 it couldn't run.
`;

export interface Result {
  code: 0 | 1 | 2;
  out: string;
  err: string;
}

const CONFIG_FILE = 'pagetwin.config.json';

function readConfig(path: string | undefined, site: string | undefined): Config {
  const file = path ?? CONFIG_FILE;
  if (path && !existsSync(path)) throw new ConfigError(`${path} doesn't exist`);
  let config = DEFAULTS;
  if (existsSync(file)) {
    try {
      config = parseConfig(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new ConfigError(`${file}: ${(e as Error).message}`);
    }
  }
  return site ? { ...config, site: siteOrigin(site) } : config;
}

type Judged = Finding & { severity: Exclude<Severity, 'off'> };

function judge(findings: readonly Finding[], config: Config): Judged[] {
  return findings.flatMap((f) => {
    const severity = config.rules[f.rule] ?? RULES[f.rule];
    return severity === 'off' ? [] : [{ ...f, severity }];
  });
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

function report(findings: readonly Judged[], pages: number): string {
  const lines: string[] = [];
  for (const where of new Set(findings.map((f) => f.where))) {
    lines.push(where);
    for (const f of findings.filter((x) => x.where === where))
      lines.push(`  ${f.severity === 'error' ? 'error  ' : 'warning'}  ${f.message}  [${f.rule}]`);
  }
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.length - errors;
  lines.push(
    `${plural(pages, 'page')}: ${plural(errors, 'error')}, ${plural(warnings, 'warning')}`,
  );
  // Page text may hold control characters that would steer a terminal.
  return `${lines.join('\n').replace(/(?!\n)\p{Cc}/gu, '')}\n`;
}

const OPTIONS = {
  site: { type: 'string' },
  config: { type: 'string' },
  max: { type: 'string', default: '20' },
  strict: { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', default: false },
} as const;

export async function run(args: readonly string[], fetcher?: Fetch): Promise<Result> {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      options: OPTIONS,
      allowPositionals: true,
    });
    if (values.help) return { code: 0, out: HELP, err: '' };
    const [command, target, extra] = positionals;
    if ((command !== 'build' && command !== 'check') || !target || extra !== undefined)
      return { code: 2, out: '', err: HELP };
    const max = Number(values.max);
    if (!Number.isInteger(max) || max < 1)
      throw new ConfigError('--max must be a whole number from 1');
    const config = readConfig(values.config, values.site);
    const live = /^https?:\/\//i.test(target);
    if (live && command === 'build') throw new ConfigError('build needs a folder, not an address');
    const made = command === 'build' ? buildFolder(target, config) : undefined;
    const site: Site = live
      ? await loadLive(target, config, max, fetcher)
      : loadFolder(target, config);
    const findings = judge(checkSite(site, config), config);
    const bad = findings.some((f) => values.strict || f.severity === 'error');
    const code = bad ? 1 : 0;
    if (values.json) {
      const all = { ok: !bad, pages: site.pages.length, ...made, findings };
      return { code, out: `${JSON.stringify(all, null, 2)}\n`, err: '' };
    }
    const wrote = made ? `wrote ${plural(made.written.length, 'file')}\n` : '';
    const kept = made?.kept.length
      ? `left alone, not made by pagetwin: ${made.kept.join(', ')}\n`
      : '';
    return { code, out: wrote + kept + report(findings, site.pages.length), err: '' };
  } catch (e) {
    const known =
      e instanceof ConfigError ||
      String((e as { code?: string }).code).startsWith('ERR_PARSE_ARGS');
    if (!known) throw e;
    return { code: 2, out: '', err: `pagetwin: ${(e as Error).message}\n` };
  }
}
