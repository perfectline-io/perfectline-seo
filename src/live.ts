// Reading a live site: its robots.txt, sitemap, llms.txt and some of its pages,
// one request at a time, only on that site, and only what its robots.txt allows.

import { type Config, ConfigError } from './config.ts';
import { readSitemap } from './files.ts';
import { readPage } from './page.ts';
import { isAllowed, parseRobots, type Robots } from './robots.ts';
import type { Page, Site } from './site.ts';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const AGENT = 'perfectline-seo';
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 5_000_000;
const MAX_REDIRECTS = 5;
const MAX_SITEMAPS = 10;

interface Got {
  url: string;
  status: number;
  type: string;
  text: string;
}

async function readBody(res: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error(`is larger than ${MAX_BYTES / 1_000_000} MB`);
    chunks.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Fetches one address. `origin` undefined means redirects may lead to another site. */
async function get(fetcher: Fetch, url: string, origin: string | undefined): Promise<Got> {
  let at = url;
  for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
    const res = await fetcher(at, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'user-agent': AGENT,
        accept: 'text/html,text/plain,text/markdown,application/xml',
      },
    });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!to) {
      const type = res.headers.get('content-type') ?? '';
      return { url: at, status: res.status, type, text: await readBody(res) };
    }
    await res.body?.cancel();
    const next = new URL(to, at);
    if (!/^https?:$/.test(next.protocol)) throw new Error(`redirects to ${next.protocol}`);
    if (origin && next.origin !== origin)
      throw new Error(`redirects to another site (${next.origin})`);
    at = next.href;
  }
  throw new Error('redirects too often');
}

const reason = (e: unknown) => {
  const err = e as Error & { cause?: { code?: string } };
  return err.name === 'TimeoutError'
    ? `didn't answer within ${TIMEOUT_MS / 1000} seconds`
    : `can't be read: ${err.cause?.code ?? err.message}`;
};

/** A text file on the site; undefined when it isn't there or an HTML page comes instead. */
async function getFile(fetcher: Fetch, url: string, origin: string): Promise<string | undefined> {
  try {
    const got = await get(fetcher, url, origin);
    const html = got.type.includes('text/html') || /^\s*<(!doctype html|html)/i.test(got.text);
    return got.status === 200 && !html ? got.text : undefined;
  } catch {
    return undefined;
  }
}

async function getSitemap(
  fetcher: Fetch,
  robots: Robots,
  origin: string,
): Promise<string[] | undefined> {
  const queue = robots.sitemaps.length ? [...robots.sitemaps] : [`${origin}/sitemap.xml`];
  let found: string[] | undefined;
  for (let n = 0; queue.length && n < MAX_SITEMAPS; n += 1) {
    const url = queue.shift() ?? '';
    if (!URL.canParse(url) || new URL(url).origin !== origin) continue;
    const xml = await getFile(fetcher, url, origin);
    if (xml === undefined) continue;
    const { index, urls } = readSitemap(xml);
    if (index) queue.push(...urls);
    found = [...(found ?? []), ...(index ? [] : urls)];
  }
  return found;
}

/** Where a page's Markdown may be: its own link, or the places pl-seo writes it. */
function markdownUrls(link: string | undefined, url: string): string[] {
  if (link && URL.canParse(link, url)) return [new URL(link, url).href];
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  if (u.pathname.endsWith('/')) return [`${u.href}index.md`];
  const bare = u.href.replace(/\.html$/, '');
  return [`${bare}.md`, `${bare}/index.md`];
}

export async function loadLive(
  start: string,
  config: Config,
  max: number,
  fetcher: Fetch = fetch,
): Promise<Site> {
  let first: Got;
  try {
    first = await get(fetcher, new URL(start).href, undefined);
  } catch (e) {
    throw new ConfigError(`${start} ${reason(e)}`);
  }
  if (first.status !== 200) throw new ConfigError(`${start} answers with status ${first.status}`);
  const { origin } = new URL(first.url);
  const robotsText = await getFile(fetcher, `${origin}/robots.txt`, origin);
  const robots = parseRobots(robotsText ?? '');
  const sitemap = await getSitemap(fetcher, robots, origin);
  const site: Site = {
    origin,
    pages: [],
    robots: robotsText,
    sitemap,
    llms: await getFile(fetcher, `${origin}/llms.txt`, origin),
    llmsFull: await getFile(fetcher, `${origin}/llms-full.txt`, origin),
    complete: false,
    unreachable: [],
  };
  const same = (sitemap ?? [])
    .map((u) => new URL(u).href)
    .filter((u) => new URL(u).origin === origin);
  const wanted = [...new Set([first.url, ...same])].slice(0, max);
  for (const url of wanted) {
    const { pathname, search } = new URL(url);
    if (url !== first.url && !isAllowed(robots, AGENT, pathname + search)) continue;
    try {
      const got = url === first.url ? first : await get(fetcher, url, origin);
      if (got.status !== 200) throw new Error(`status ${got.status}`);
      if (got.type.includes('text/html'))
        site.pages.push(await livePage(fetcher, got, url, config, origin));
    } catch (e) {
      site.unreachable.push({ where: url, message: reason(e) });
    }
  }
  return site;
}

async function livePage(
  fetcher: Fetch,
  got: Got,
  url: string,
  config: Config,
  origin: string,
): Promise<Page> {
  const facts = readPage(got.text, config.ignore);
  let markdown: Page['markdown'];
  for (const where of markdownUrls(facts.markdown, got.url)) {
    if (new URL(where).origin !== origin) continue;
    const text = await getFile(fetcher, where, origin);
    if (text === undefined) continue;
    markdown = { where, text };
    break;
  }
  return { where: url, urls: [...new Set([got.url, url])], facts, markdown };
}
