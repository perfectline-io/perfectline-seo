// pagetwin.config.json: everything is optional, and a key it doesn't know is an
// error, so a typo can't quietly switch a check off.

import { RULES, type RuleId } from './rules.ts';

export type Severity = 'error' | 'warn' | 'off';

export interface Config {
  /** The site's address, such as https://example.com. Default: the home page's canonical. */
  site?: string;
  /** The site's name and one-line summary, for llms.txt. */
  name?: string;
  summary?: string;
  /** More about the site, in Markdown, for llms.txt. */
  details?: string;
  /** Parts of pages to leave out: a tag, .class or #id. */
  ignore: string[];
  /** Pages to leave alone: paths from the build folder, * for any text. */
  exclude: string[];
  robots: { disallow: string[]; block: string[] };
  rules: Partial<Record<RuleId, Severity>>;
}

export class ConfigError extends Error {}

export const DEFAULTS: Config = {
  ignore: [],
  exclude: [],
  robots: { disallow: [], block: [] },
  rules: {},
};

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);

function only(o: Dict, known: readonly string[], where: string): void {
  const unknown = Object.keys(o).find((k) => !known.includes(k));
  if (unknown) throw new ConfigError(`${where}"${unknown}" isn't a setting`);
}

function text(o: Dict, key: string): string | undefined {
  const v = o[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !v.trim()) throw new ConfigError(`"${key}" must be text`);
  return v.trim();
}

function texts(o: Dict, key: string): string[] {
  const v = o[key] ?? [];
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === 'string' && x !== ''))
    throw new ConfigError(`"${key}" must be a list of texts`);
  if (v.some((x) => /[\r\n]/.test(x))) throw new ConfigError(`"${key}" can't hold line breaks`);
  return v;
}

export function siteOrigin(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || !/^https?:$/.test(url.protocol))
    throw new ConfigError(`the site must be an address like https://example.com, not "${value}"`);
  if (url.pathname !== '/')
    throw new ConfigError(
      'a site in a subfolder is not supported: give the address without a path',
    );
  return url.origin;
}

export function parseConfig(json: string): Config {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch (e) {
    throw new ConfigError(`not valid JSON: ${(e as Error).message}`);
  }
  if (!isDict(o)) throw new ConfigError('the config must be an object');
  only(o, ['site', 'name', 'summary', 'details', 'ignore', 'exclude', 'robots', 'rules'], '');
  const robots = o.robots ?? {};
  const rules = o.rules ?? {};
  if (!isDict(robots)) throw new ConfigError('"robots" must be an object');
  if (!isDict(rules)) throw new ConfigError('"rules" must be an object');
  only(robots, ['disallow', 'block'], 'robots: ');
  only(rules, Object.keys(RULES), 'rules: ');
  for (const [id, level] of Object.entries(rules)) {
    if (level !== 'error' && level !== 'warn' && level !== 'off')
      throw new ConfigError(`rules: "${id}" must be "error", "warn" or "off"`);
  }
  const ignore = texts(o, 'ignore');
  const odd = ignore.find((s) => !/^[.#]?[\w-]+$/.test(s));
  if (odd) throw new ConfigError(`ignore: "${odd}" must be a tag, a .class or an #id`);
  const config: Config = {
    ignore,
    exclude: texts(o, 'exclude'),
    robots: { disallow: texts(robots, 'disallow'), block: texts(robots, 'block') },
    rules: rules as Config['rules'],
  };
  const site = text(o, 'site');
  if (site) config.site = siteOrigin(site);
  for (const key of ['name', 'summary', 'details'] as const) {
    const v = text(o, key);
    if (v) config[key] = v;
  }
  return config;
}
