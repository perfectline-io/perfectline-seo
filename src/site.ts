// A site as the checks see it. A build folder (folder.ts) and a live site
// (live.ts) both load into this shape.

import type { Config } from './config.ts';
import type { PageFacts } from './page.ts';
import { pageFindings } from './page.ts';
import { isAllowed, parseRobots } from './robots.ts';
import type { Finding, RuleId } from './rules.ts';
import { linkDifference, markdownSays, pageSays, wordDifference } from './twin.ts';

export interface Page {
  /** The file in the build, or the URL. */
  where: string;
  /** Addresses this page may be served at, the likeliest first. */
  urls: string[];
  facts: PageFacts;
  markdown: { where: string; text: string } | undefined;
}

export interface Site {
  origin: string;
  pages: Page[];
  robots: string | undefined;
  /** Every URL in the sitemap, or undefined without one. */
  sitemap: string[] | undefined;
  llms: string | undefined;
  llmsFull: string | undefined;
  /** Whether `pages` is the whole site; false for a live site, where only some are read. */
  complete: boolean;
  /** What couldn't be read. */
  unreachable: { where: string; message: string }[];
}

/** The address a page goes by: its canonical when that is the page itself. */
export function pageUrl(p: Page): string {
  const own = canonicalOf(p);
  return own && p.urls.includes(own) ? own : (p.urls[0] ?? '');
}

export function canonicalOf(p: Page): string | undefined {
  const c = p.facts.canonical;
  return c && URL.canParse(c, p.urls[0]) ? new URL(c, p.urls[0]).href : undefined;
}

/** A page meant to be found: not noindex, not a redirect, not a copy of another page. */
export function isIndexed(p: Page): boolean {
  const c = canonicalOf(p);
  return !p.facts.noindex && !p.facts.redirect && (!c || p.urls.includes(c));
}

// Crawlers that fetch pages to answer people. Blocking the ones that only
// collect training data is a choice pagetwin has no opinion on.
const ANSWER_BOTS = ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot'];

function robotsFindings(site: Site, config: Config): Finding[] {
  if (site.robots === undefined)
    return [{ rule: 'robots', where: 'robots.txt', message: 'is missing' }];
  const robots = parseRobots(site.robots);
  const blocked = (agent: string) =>
    site.pages.filter(isIndexed).filter((p) => {
      const u = new URL(pageUrl(p));
      return !isAllowed(robots, agent, u.pathname + u.search);
    });
  const chosen = config.robots.block.map((b) => b.toLowerCase());
  const report = (rule: RuleId, agents: string[]): Finding[] =>
    agents
      .filter((a) => !chosen.includes(a.toLowerCase()))
      .flatMap((agent) => {
        const pages = blocked(agent);
        const first = pages[0];
        if (!first) return [];
        const more = pages.length > 1 ? ` and ${pages.length - 1} more` : '';
        const message = `keeps ${agent === '*' ? 'crawlers' : agent} from ${pageUrl(first)}${more}`;
        return [{ rule, where: 'robots.txt', message }];
      });
  const everyone = report('robots-blocks', ['*', 'Googlebot', 'Bingbot']);
  return everyone.some((f) => f.message.startsWith('keeps crawlers'))
    ? everyone.slice(0, 1)
    : [...everyone, ...report('robots-blocks-ai', ANSWER_BOTS)];
}

function sitemapFindings(site: Site): Finding[] {
  if (!site.sitemap) return [{ rule: 'sitemap', where: 'sitemap.xml', message: 'is missing' }];
  if (!site.complete) return [];
  const listed = new Set(site.sitemap);
  const known = new Map(site.pages.flatMap((p) => p.urls.map((u) => [u, p] as const)));
  const out: Finding[] = [];
  for (const url of listed) {
    const page = known.get(url);
    const why = !page
      ? "isn't a page in this build"
      : isIndexed(page)
        ? undefined
        : 'is marked noindex, redirects or names another page as canonical';
    if (why) out.push({ rule: 'sitemap-page', where: 'sitemap.xml', message: `${url} ${why}` });
  }
  for (const p of site.pages.filter(isIndexed)) {
    if (!p.urls.some((u) => listed.has(u)))
      out.push({ rule: 'sitemap-page', where: p.where, message: "isn't in the sitemap" });
  }
  return out;
}

function canonicalFindings(site: Site, p: Page): Finding[] {
  const c = canonicalOf(p);
  if (!c || p.facts.noindex || p.urls.includes(c) || !site.complete) return [];
  const target = site.pages.find((o) => o.urls.includes(c));
  if (target && isIndexed(target)) return [];
  const message = `the canonical is ${c}, which isn't an indexed page in this build; this page is ${p.urls[0]}`;
  return [{ rule: 'canonical-target', where: p.where, message }];
}

function twinFindings(p: Page, config: Config): Finding[] {
  if (!p.markdown)
    return [{ rule: 'markdown-missing', where: p.where, message: 'has no Markdown version' }];
  const base = p.urls[0] ?? '';
  const page = pageSays(p.facts.roots, base, config.ignore);
  const twin = markdownSays(p.markdown.text, base);
  const words = wordDifference(page, twin);
  const links = linkDifference(page, twin);
  const { where } = p.markdown;
  const out: Finding[] = [];
  if (words)
    out.push({
      rule: 'markdown-words',
      where,
      message: `doesn't say what the page says: ${words}`,
    });
  if (links)
    out.push({ rule: 'markdown-links', where, message: `has other links than the page: ${links}` });
  return out;
}

export function checkSite(site: Site, config: Config): Finding[] {
  const out: Finding[] = site.unreachable.map((u) => ({ rule: 'unreachable', ...u }));
  out.push(...robotsFindings(site, config), ...sitemapFindings(site));
  if (site.llms === undefined) out.push({ rule: 'llms', where: 'llms.txt', message: 'is missing' });
  if (site.llmsFull === undefined)
    out.push({ rule: 'llms-full', where: 'llms-full.txt', message: 'is missing' });
  for (const p of site.pages) {
    if (p.facts.redirect) continue;
    out.push(...pageFindings(p.facts, p.where, p.urls), ...canonicalFindings(site, p));
    if (isIndexed(p)) out.push(...twinFindings(p, config));
  }
  return out;
}
