// What one page says about itself, and the rules for it.

import {
  attr,
  contentRoots,
  type Element,
  elements,
  type Ignore,
  parseHtml,
  rawText,
} from './html.ts';
import type { Finding, RuleId } from './rules.ts';

export interface PageFacts {
  roots: Element[];
  lang: string | undefined;
  titles: string[];
  description: string | undefined;
  canonical: string | undefined;
  noindex: boolean;
  redirect: boolean;
  h1: string[];
  og: Record<string, string>;
  jsonLd: string[];
  imagesWithoutAlt: string[];
  markdown: string | undefined;
  modified: string | undefined;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

export function readPage(html: string, ignore: Ignore = []): PageFacts {
  const doc = parseHtml(html);
  const f: PageFacts = {
    roots: contentRoots(doc, ignore),
    lang: undefined,
    titles: [],
    description: undefined,
    canonical: undefined,
    noindex: false,
    redirect: false,
    h1: [],
    og: {},
    jsonLd: [],
    imagesWithoutAlt: [],
    markdown: undefined,
    modified: undefined,
  };
  for (const el of elements(doc)) readElement(el, f);
  return f;
}

function readElement(el: Element, f: PageFacts): void {
  switch (el.tagName) {
    case 'html':
      f.lang = attr(el, 'lang')?.trim() || undefined;
      break;
    case 'title':
      // An <svg> may have a <title> of its own.
      if (el.namespaceURI === 'http://www.w3.org/1999/xhtml') f.titles.push(clean(rawText(el)));
      break;
    case 'h1':
      f.h1.push(clean(rawText(el)));
      break;
    case 'img':
      if (attr(el, 'alt') === undefined && attr(el, 'aria-hidden') !== 'true')
        f.imagesWithoutAlt.push((attr(el, 'src') ?? '').slice(0, 80));
      break;
    case 'script':
      if (attr(el, 'type')?.toLowerCase() === 'application/ld+json') f.jsonLd.push(rawText(el));
      break;
    case 'link':
      readLink(el, f);
      break;
    case 'meta':
      readMeta(el, f);
      break;
  }
}

function readLink(el: Element, f: PageFacts): void {
  const rel = (attr(el, 'rel') ?? '').toLowerCase().split(/\s+/);
  const href = attr(el, 'href')?.trim();
  if (rel.includes('canonical')) f.canonical ??= href;
  if (rel.includes('alternate') && attr(el, 'type')?.toLowerCase() === 'text/markdown')
    f.markdown ??= href;
}

function readMeta(el: Element, f: PageFacts): void {
  const content = clean(attr(el, 'content') ?? '');
  const name = (attr(el, 'name') ?? attr(el, 'property') ?? '').toLowerCase();
  if (attr(el, 'http-equiv')?.toLowerCase() === 'refresh' && /url\s*=/i.test(content))
    f.redirect = true;
  if (name === 'description') f.description ??= content;
  if ((name === 'robots' || name === 'googlebot') && /\b(noindex|none)\b/i.test(content))
    f.noindex = true;
  if (name.startsWith('og:')) f.og[name] ??= content;
  if (name === 'article:modified_time') f.modified ??= content;
}

function jsonLdProblem(block: string): string | undefined {
  let doc: unknown;
  try {
    doc = JSON.parse(block);
  } catch {
    return "structured data (JSON-LD) isn't valid JSON";
  }
  const all = Array.isArray(doc) ? doc : [doc];
  const ok = all.every((d) =>
    /https?:\/\/schema\.org/.test(
      JSON.stringify((d as Record<string, unknown>)?.['@context']) ?? '',
    ),
  );
  return ok ? undefined : 'structured data (JSON-LD) needs "@context": "https://schema.org"';
}

const length = (s: string) => [...s].length;

/** The rules a page can be judged on by itself. `urls` are the addresses it may be served at. */
export function pageFindings(f: PageFacts, where: string, urls: readonly string[]): Finding[] {
  const out: Finding[] = [];
  const say = (rule: RuleId, message: string) => out.push({ rule, where, message });
  if (!f.lang) say('lang', 'add the language to <html>, such as lang="en"');
  const title = f.titles[0];
  if (f.titles.length !== 1 || !title)
    say('title', `needs one <title> with text (has ${f.titles.filter(Boolean).length})`);
  else if (length(title) < 10 || length(title) > 65)
    say('title-length', `the title has ${length(title)} characters; 10 to 65 show in full`);
  if (!f.h1.some(Boolean)) say('h1', 'needs an <h1> with text');
  else if (f.h1.length > 1)
    say('h1-many', `has ${f.h1.length} <h1>; one says what the page is about`);
  const bare = f.imagesWithoutAlt;
  if (bare.length)
    say('alt', `${bare.length} <img> without alt (${bare[0]}); use alt="" for decoration`);
  for (const block of f.jsonLd) {
    const problem = jsonLdProblem(block);
    if (problem) say('json-ld', problem);
  }
  if (!f.noindex) indexedFindings(f, urls, say);
  return out;
}

function indexedFindings(
  f: PageFacts,
  urls: readonly string[],
  say: (rule: RuleId, message: string) => void,
): void {
  if (!f.description) say('description', 'add <meta name="description">');
  else if (length(f.description) < 50 || length(f.description) > 160)
    say(
      'description-length',
      `the description has ${length(f.description)} characters; aim for 50 to 160`,
    );
  if (!f.canonical) say('canonical', `add <link rel="canonical" href="${urls[0]}">`);
  if (!f.jsonLd.length) say('json-ld-missing', 'has no structured data (JSON-LD)');
  const missing = ['og:title', 'og:description', 'og:url', 'og:type'].filter((p) => !f.og[p]);
  if (missing.length) say('open-graph', `add ${missing.join(', ')}`);
  if (f.og['og:url'] && f.canonical && f.og['og:url'] !== f.canonical)
    say('open-graph', `og:url is ${f.og['og:url']}, but the canonical is ${f.canonical}`);
  if (!f.markdown)
    say(
      'markdown-link',
      'add <link rel="alternate" type="text/markdown"> so agents find the Markdown',
    );
}
