import { describe, expect, it } from 'vitest';
import { run } from './cli.ts';

const SITE = 'https://example.com';
type Reply = { status?: number; type?: string; body?: string; to?: string } | Error;

const html = (text: string, head = '') =>
  ({
    type: 'text/html',
    body: `<html lang="en"><head>${head}</head><main><h1>${text}</h1></main>`,
  }) as const;

async function check(replies: Record<string, Reply>, ...args: string[]) {
  const asked: string[] = [];
  const r = await run(['check', `${SITE}/`, '--json', ...args], async (url) => {
    asked.push(url.replace(SITE, ''));
    const reply = replies[url.replace(SITE, '')] ?? { status: 404 };
    if (reply instanceof Error) throw reply;
    const headers: Record<string, string> = { 'content-type': reply.type ?? 'text/plain' };
    if (reply.to) headers.location = reply.to;
    return new Response(reply.body ?? '', {
      status: reply.to ? 301 : (reply.status ?? 200),
      headers,
    });
  });
  const findings = r.out
    ? (JSON.parse(r.out).findings as { rule: string; where: string; message: string }[])
    : [];
  return { ...r, asked, findings, of: (rule: string) => findings.filter((f) => f.rule === rule) };
}

const sitemap = (...paths: string[]) => ({
  body: `<urlset>${paths.map((p) => `<url><loc>${p.startsWith('http') ? p : SITE + p}</loc></url>`).join('')}</urlset>`,
});

describe('a live site', () => {
  it('compares each page with its Markdown', async () => {
    const r = await check({
      '/': html('Home'),
      '/index.md': { body: '# Home' },
      '/robots.txt': { body: `User-agent: *\nAllow: /\nSitemap: ${SITE}/map.xml` },
      '/map.xml': { body: `<sitemapindex><loc>${SITE}/m1.xml</loc></sitemapindex>` },
      '/m1.xml': sitemap('/', '/a', '/b.html', 'https://other.example/x'),
      '/a': html('A', '<link rel="alternate" type="text/markdown" href="/md/a.md">'),
      '/md/a.md': { body: '# Not A' },
      '/b.html': html('B'),
      '/b/index.md': { body: '# B' },
      '/llms.txt': { body: '# x' },
    });
    expect(r.of('markdown-words').map((f) => f.where)).toEqual([`${SITE}/md/a.md`]);
    expect(r.of('markdown-missing')).toEqual([]);
    expect(r.of('llms')).toEqual([]);
    expect(r.of('llms-full')).toHaveLength(1);
    expect(r.asked.some((u) => u.includes('other.example'))).toBe(false);
  });

  it('does not take an HTML page for a text file', async () => {
    const r = await check({
      '/': html('Home'),
      '/llms.txt': html('Home'),
      '/index.md': { body: '<!doctype html>' },
    });
    expect(r.of('llms')).toHaveLength(1);
    expect(r.of('markdown-missing')).toHaveLength(1);
    expect(r.of('sitemap')).toHaveLength(1);
  });

  it('reads no more pages than --max, and none that robots.txt forbids', async () => {
    const site = {
      '/': html('Home'),
      '/robots.txt': { body: 'User-agent: *\nDisallow: /no' },
      '/sitemap.xml': sitemap('/no', '/1', '/2'),
      '/1': html('1'),
    };
    const r = await check(site, '--max', '3');
    expect(r.asked).toContain('/1');
    expect(r.asked).not.toContain('/no');
    expect(r.asked).not.toContain('/2');
  });

  it('reports pages it cannot read', async () => {
    const timeout = Object.assign(new Error('x'), { name: 'TimeoutError' });
    const r = await check({
      '/': html('Home'),
      '/sitemap.xml': sitemap('/gone', '/slow', '/away', '/loop', '/big', '/ftp'),
      '/slow': timeout,
      '/away': { to: 'https://other.example/' },
      '/loop': { to: '/loop' },
      '/big': { type: 'text/html', body: 'x'.repeat(5_000_001) },
      '/ftp': { to: 'ftp://example.com/' },
    });
    expect(r.of('unreachable').map((f) => f.message)).toEqual([
      "can't be read: status 404",
      "didn't answer within 15 seconds",
      "can't be read: redirects to another site (https://other.example)",
      "can't be read: redirects too often",
      "can't be read: is larger than 5 MB",
      "can't be read: redirects to ftp:",
    ]);
  });

  it('stops when the first page fails', async () => {
    expect((await check({})).err).toContain('answers with status 404');
    expect((await check({ '/': new Error('no route') })).err).toContain('no route');
  });
});
