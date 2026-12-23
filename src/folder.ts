// Reading a build folder, and writing the missing files into it.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { type Config, ConfigError, siteOrigin } from './config.ts';
import { type Entry, llmsFullTxt, llmsTxt, readSitemap, robotsTxt, sitemapXml } from './files.ts';
import { toMarkdown } from './markdown.ts';
import { readPage } from './page.ts';
import { pathMatches } from './robots.ts';
import { isIndexed, type Page, pageUrl, type Site } from './site.ts';

/** The list of files pagetwin made, with their hashes. It lies in the build folder. */
export const MANIFEST = '.pagetwin.json';

function htmlFiles(dir: string, under = ''): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true })
    .flatMap((e) => {
      const rel = posix.join(under, e.name);
      if (e.name.startsWith('.') || e.name === 'node_modules') return [];
      if (e.isDirectory()) return htmlFiles(dir, rel);
      return e.isFile() && e.name.endsWith('.html') ? [rel] : [];
    })
    .sort();
}

/** The addresses hosts serve a file at: about/index.html is /about/ or /about. */
export function urlsFor(rel: string, origin: string): string[] {
  const path = rel.split('/').map(encodeURIComponent).join('/');
  const bare = path.replace(/(^|\/)index\.html$/, '$1');
  if (bare !== path) {
    const out = [`${origin}/${bare}`, `${origin}/${path}`];
    if (bare) out.splice(1, 0, `${origin}/${bare.slice(0, -1)}`);
    return out;
  }
  const clean = path.slice(0, -'.html'.length);
  return [`${origin}/${path}`, `${origin}/${clean}`, `${origin}/${clean}/`];
}

const markdownPath = (rel: string) => rel.replace(/\.html$/, '.md');

function read(dir: string, rel: string): string | undefined {
  const path = join(dir, rel);
  return existsSync(path) && lstatSync(path).isFile() ? readFileSync(path, 'utf8') : undefined;
}

function sitemapUrls(dir: string, name: string, origin: string, depth = 0): string[] {
  const xml = read(dir, name);
  if (xml === undefined) return [];
  const { index, urls } = readSitemap(xml);
  if (!index) return urls;
  // A sitemap of sitemaps, as some frameworks make. Only files in this folder are read.
  return urls
    .filter((u) => depth < 2 && new URL(u).origin === origin)
    .flatMap((u) => {
      const rel = posix.normalize(decodeURIComponent(new URL(u).pathname.slice(1)));
      return rel.startsWith('..') ? [] : sitemapUrls(dir, rel, origin, depth + 1);
    });
}

const SITEMAPS = ['sitemap.xml', 'sitemap-index.xml', 'sitemap_index.xml'];

function originOf(dir: string, config: Config): string {
  if (config.site) return siteOrigin(config.site);
  const home = read(dir, 'index.html');
  const canonical = home ? readPage(home).canonical : undefined;
  if (canonical && URL.canParse(canonical)) return new URL(canonical).origin;
  throw new ConfigError(
    'give the site\'s address with --site https://example.com, "site" in the config, or a canonical link on the home page',
  );
}

export function loadFolder(dir: string, config: Config): Site {
  if (!existsSync(dir) || !lstatSync(dir).isDirectory())
    throw new ConfigError(`${dir} isn't a folder`);
  const files = htmlFiles(dir).filter(
    (rel) => !config.exclude.some((x) => pathMatches(`${x}$`, rel)),
  );
  if (!files.length) throw new ConfigError(`${dir} has no HTML pages`);
  const origin = originOf(dir, config);
  const pages = files.map((rel): Page => {
    const facts = readPage(readFileSync(join(dir, rel), 'utf8'), config.ignore);
    // Hosts serve these for a missing page or an error, whatever they say about themselves.
    if (/^(404|500)(\/index)?\.html$/.test(rel)) facts.noindex = true;
    const urls = urlsFor(rel, origin);
    const where = linkedMarkdown(facts.markdown, urls[0] ?? '', origin) ?? markdownPath(rel);
    const text = read(dir, where);
    return { where: rel, urls, facts, markdown: text === undefined ? undefined : { where, text } };
  });
  const map = SITEMAPS.find((name) => existsSync(join(dir, name)));
  return {
    origin,
    pages,
    robots: read(dir, 'robots.txt'),
    sitemap: map ? sitemapUrls(dir, map, origin) : undefined,
    llms: read(dir, 'llms.txt'),
    llmsFull: read(dir, 'llms-full.txt'),
    complete: true,
    unreachable: [],
  };
}

/** The file a page's own Markdown link names, if it is on this site. */
function linkedMarkdown(
  href: string | undefined,
  base: string,
  origin: string,
): string | undefined {
  if (!href || !URL.canParse(href, base)) return undefined;
  const url = new URL(href, base);
  if (url.origin !== origin || !url.pathname.endsWith('.md')) return undefined;
  const rel = posix.normalize(decodeURIComponent(url.pathname.slice(1)));
  return rel.startsWith('..') ? undefined : rel;
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

function readManifest(dir: string): Record<string, string> {
  try {
    const o: unknown = JSON.parse(read(dir, MANIFEST) ?? '{}');
    return typeof o === 'object' && o !== null ? (o as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export interface Written {
  written: string[];
  /** Files that were there and that pagetwin didn't make, or that were edited since. */
  kept: string[];
}

function entryFor(page: Page, origin: string, markdown: string, rel: string): Entry {
  const { facts } = page;
  return {
    title: facts.h1.find(Boolean) ?? facts.titles[0] ?? page.where,
    url: pageUrl(page),
    markdownUrl: `${origin}/${rel.split('/').map(encodeURIComponent).join('/')}`,
    description: facts.description ?? '',
    markdown,
    modified: facts.modified,
  };
}

/** Writes a Markdown twin for every indexed page and the site's own files. */
export function buildFolder(dir: string, config: Config): Written {
  const site = loadFolder(dir, config);
  const made = readManifest(dir);
  const result: Written = { written: [], kept: [] };
  const next: Record<string, string> = {};
  // Returns what the file holds afterwards.
  const put = (rel: string, text: string): string => {
    const path = join(dir, rel);
    const there = existsSync(path) || isLink(path);
    const old = read(dir, rel);
    if (there && (old === undefined || made[rel] !== hash(old))) {
      result.kept.push(rel);
      return old ?? text;
    }
    writeFileSync(path, text);
    next[rel] = hash(text);
    result.written.push(rel);
    return text;
  };
  const entries = site.pages.filter(isIndexed).map((page) => {
    const own = linkedMarkdown(page.facts.markdown, page.urls[0] ?? '', site.origin);
    const sibling = markdownPath(page.where);
    // Follow the page's link only into a folder that exists.
    const rel = own && existsSync(join(dir, posix.dirname(own))) ? own : sibling;
    const markdown = put(rel, toMarkdown(page.facts.roots, page.urls[0] ?? '', config.ignore));
    return entryFor(page, site.origin, markdown, rel);
  });
  const home = site.pages.find((p) => p.where === 'index.html')?.facts;
  const about = {
    name: config.name ?? home?.og['og:site_name'] ?? home?.titles[0] ?? new URL(site.origin).host,
    summary: config.summary ?? home?.description,
    details: config.details,
  };
  const theirs = SITEMAPS.find((s) => existsSync(join(dir, s)) && !made[s]);
  if (theirs) result.kept.push(theirs);
  else put('sitemap.xml', sitemapXml(entries));
  put('robots.txt', robotsTxt(site.origin, theirs ?? 'sitemap.xml', config.robots));
  put('llms.txt', llmsTxt(about, entries));
  put('llms-full.txt', llmsFullTxt(entries));
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify(next, null, 2)}\n`);
  return result;
}

function isLink(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}
