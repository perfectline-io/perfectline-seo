import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run } from './cli.ts';

const SITE = 'https://example.com';
let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagetwin-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const at = (rel: string) => join(dir, rel);
function put(rel: string, text: string): void {
  mkdirSync(dirname(at(rel)), { recursive: true });
  writeFileSync(at(rel), text);
}
const get = (rel: string) => readFileSync(at(rel), 'utf8');

interface PageOptions {
  head?: string;
  body?: string;
  canonical?: string;
  markdown?: string;
}
/** A page with nothing wrong with it. */
function page(path: string, o: PageOptions = {}): string {
  const canonical = o.canonical ?? `${SITE}${path}`;
  const description = 'A page about one thing, described in enough words to be useful.';
  return `<!doctype html><html lang="en"><head><title>A page about ${path}</title>
<meta name="description" content="${description}"><link rel="canonical" href="${canonical}">
<link rel="alternate" type="text/markdown" href="${o.markdown ?? 'index.md'}">
<meta property="og:title" content="t"><meta property="og:description" content="d">
<meta property="og:url" content="${canonical}"><meta property="og:type" content="website">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script>${o.head ?? ''}</head>
<body><main><h1>Page ${path}</h1>${o.body ?? '<p>It costs $29.</p>'}</main></body></html>`;
}

const json = async (...args: string[]) => {
  const r = await run([...args, '--json']);
  return { code: r.code, ...JSON.parse(r.out) } as {
    code: number;
    written: string[];
    kept: string[];
    findings: { rule: string; where: string; message: string; severity: string }[];
  };
};
const rules = async (...args: string[]) =>
  (await json('check', dir, ...args)).findings.map((f) => f.rule);

describe('build', () => {
  it('writes what is missing, and the result passes even with --strict', async () => {
    put('index.html', page('/', { head: '<meta property="og:site_name" content="Example">' }));
    put(
      'about/index.html',
      page('/about/', {
        head: '<meta property="article:modified_time" content="2026-12-01T10:00:00Z">',
      }),
    );
    const r = await run(['build', dir, '--strict']);
    expect(r.out).toBe('wrote 6 files\n2 pages: 0 errors, 0 warnings\n');
    expect(r.code).toBe(0);
    expect(get('about/index.md')).toBe('# Page /about/\n\nIt costs $29.\n');
    expect(get('robots.txt')).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
    expect(get('sitemap.xml')).toContain(
      `<url><loc>${SITE}/about/</loc><lastmod>2026-12-01</lastmod></url>`,
    );
    expect(get('sitemap.xml')).toContain(`<url><loc>${SITE}/</loc></url>`);
    expect(get('llms.txt')).toMatch(/^# Example\n\n> A page about one thing/);
    expect(get('llms.txt')).toContain(`- [Page /about/](${SITE}/about/index.md): A page`);
    expect(get('llms-full.txt')).toContain(`<!-- ${SITE}/about/ -->`);
  });

  it('renews its own files, and never touches others or edited ones', async () => {
    put('index.html', page('/'));
    put('robots.txt', 'User-agent: *\nAllow: /\n');
    await run(['build', dir]);
    put('index.html', page('/', { body: '<p>It costs $39.</p>' }));
    put('llms.txt', '# Mine\n');
    const r = await json('build', dir);
    expect(r.kept.sort()).toEqual(['llms.txt', 'robots.txt']);
    expect(get('index.md')).toContain('$39');
    expect(get('llms.txt')).toBe('# Mine\n');
  });

  it('keeps a hand-written twin, and says when it differs', async () => {
    put('index.html', page('/'));
    put('index.md', '# Page /\n\nIt costs $19.\n');
    const r = await run(['build', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('left alone, not made by pagetwin: index.md');
    expect(r.out).toContain('1 word missing ($29), 1 word not on the page ($19)');
    expect(get('index.md')).toContain('$19');
  });

  it('does not write through a symbolic link', async () => {
    put('index.html', page('/'));
    symlinkSync(at('elsewhere.txt'), at('llms.txt'));
    expect((await json('build', dir)).kept).toContain('llms.txt');
    expect(existsSync(at('elsewhere.txt'))).toBe(false);
  });

  it('leaves out noindex pages, redirects, copies, error pages and excluded ones', async () => {
    put('index.html', page('/'));
    put(
      'hidden/index.html',
      page('/hidden/', { head: '<meta name="robots" content="noindex, follow">' }),
    );
    put('old/index.html', '<meta http-equiv="refresh" content="0; url=/">');
    put('copy/index.html', page('/', {}));
    put('404.html', page('/404'));
    put('demo/index.html', '<p>x</p>');
    put('pagetwin.config.json', '{"exclude":["demo/*"]}');
    const r = await json('build', dir, '--config', at('pagetwin.config.json'));
    expect(r.findings).toEqual([]);
    expect(r.written).toEqual([
      'index.md',
      'sitemap.xml',
      'robots.txt',
      'llms.txt',
      'llms-full.txt',
    ]);
    expect(get('sitemap.xml').match(/<loc>/g)).toHaveLength(1);
  });

  it('uses the sitemap a framework made, and the config', async () => {
    put('index.html', page('/', { body: '<p>Yes</p><p class="ad">No</p>' }));
    put(
      'sitemap-index.xml',
      `<sitemapindex><sitemap><loc>${SITE}/sitemap-0.xml</loc></sitemap></sitemapindex>`,
    );
    put('sitemap-0.xml', `<urlset><url><loc>${SITE}/</loc></url></urlset>`);
    put(
      'c.json',
      JSON.stringify({
        site: SITE,
        name: 'N',
        summary: 'S',
        details: 'D',
        ignore: ['.ad'],
        robots: { disallow: ['/api/'], block: ['GPTBot'] },
      }),
    );
    const r = await json('build', dir, '--config', at('c.json'));
    expect(r.findings).toEqual([]);
    expect(existsSync(at('sitemap.xml'))).toBe(false);
    expect(get('robots.txt')).toBe(
      `User-agent: *\nDisallow: /api/\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: ${SITE}/sitemap-index.xml\n`,
    );
    expect(get('index.md')).not.toContain('No');
    expect(get('llms.txt')).toMatch(/^# N\n\n> S\n\nD\n/);
  });

  it('puts the Markdown where the page says it is', async () => {
    put('index.html', page('/'));
    put('a.html', page('/a', { markdown: '/a.md' }));
    put('b/index.html', page('/b/', { markdown: '/b.md' }));
    const r = await json('build', dir);
    expect(r.findings).toEqual([]);
    expect(r.written).toContain('a.md');
    expect(r.written).toContain('b.md');
  });
});

describe('check', () => {
  it('names everything a bare page lacks', async () => {
    put('index.html', '<html><body><img src="a.png"><p>x</p></body></html>');
    const found = await rules('--site', SITE);
    for (const rule of [
      'lang',
      'title',
      'h1',
      'alt',
      'description',
      'canonical',
      'json-ld-missing',
      'open-graph',
      'markdown-link',
      'markdown-missing',
      'robots',
      'sitemap',
      'llms',
      'llms-full',
    ])
      expect(found).toContain(rule);
  });

  it('gives advice on lengths, a second h1, og:url and broken structured data', async () => {
    put(
      'index.html',
      `<html lang="en"><title>Short</title><meta name="description" content="Short"><link rel="canonical" href="${SITE}/"><meta property="og:url" content="${SITE}/x"><h1>a</h1><h1>b</h1><script type="application/ld+json">{</script><script type="application/ld+json">[{"@type":"Thing"}]</script>`,
    );
    const { findings } = await json('build', dir);
    const found = findings.map((f) => f.rule);
    for (const rule of ['title-length', 'description-length', 'h1-many', 'open-graph', 'json-ld'])
      expect(found).toContain(rule);
    expect(found.filter((r) => r === 'json-ld')).toHaveLength(2);
  });

  it('checks the sitemap both ways, and the canonical', async () => {
    put('index.html', page('/'));
    put('a/index.html', page('/a/'));
    put('n/index.html', page('/n/', { head: '<meta name="robots" content="none">' }));
    put('wrong/index.html', page('/gone/'));
    await run(['build', dir]);
    put(
      'sitemap.xml',
      `<urlset><url><loc>${SITE}/</loc></url><url><loc>${SITE}/n/</loc></url><url><loc>${SITE}/zzz</loc></url></urlset>`,
    );
    const { findings } = await json('check', dir);
    expect(findings.map((f) => [f.rule, f.where])).toEqual([
      ['sitemap-page', 'sitemap.xml'],
      ['sitemap-page', 'sitemap.xml'],
      ['sitemap-page', 'a/index.html'],
      ['canonical-target', 'wrong/index.html'],
    ]);
  });

  it('sees a robots.txt that keeps crawlers out', async () => {
    put('index.html', page('/'));
    put('a/index.html', page('/a/'));
    await run(['build', dir]);
    put('robots.txt', 'User-agent: *\nDisallow: /');
    const { findings } = await json('check', dir);
    expect(findings.map((f) => f.message)).toEqual([`keeps crawlers from ${SITE}/a/ and 1 more`]);
    put('robots.txt', 'User-agent: PerplexityBot\nDisallow: /a');
    expect(await rules()).toEqual(['robots-blocks-ai']);
    put('c.json', '{"robots":{"block":["perplexitybot"]}}');
    expect(await rules('--config', at('c.json'))).toEqual([]);
  });

  it('follows the severities in the config, and --strict', async () => {
    put('index.html', page('/').replace('<h1>', '<h1>Two</h1><h1>'));
    await run(['build', dir]);
    expect((await run(['check', dir])).code).toBe(0);
    expect((await run(['check', dir, '--strict'])).code).toBe(1);
    put('c.json', '{"rules":{"h1-many":"error"}}');
    expect((await run(['check', dir, '--config', at('c.json')])).code).toBe(1);
    put('c.json', '{"rules":{"h1-many":"off"}}');
    expect((await run(['check', dir, '--strict', '--config', at('c.json')])).code).toBe(0);
  });

  it('changes nothing', async () => {
    put('index.html', page('/'));
    await run(['check', dir]);
    expect(existsSync(at('index.md'))).toBe(false);
  });
});

describe('the command line', () => {
  it('helps', async () => {
    expect((await run(['--help'])).code).toBe(0);
    for (const args of [[], ['build'], ['fly', 'x'], ['check', 'a', 'b']])
      expect((await run(args)).code).toBe(2);
  });
  it.each([
    [['check', '/nowhere'], "isn't a folder"],
    [['check', '.', '--max', '0'], '--max'],
    [['check', '.', '--nope'], '--nope'],
    [['build', 'https://example.com'], 'needs a folder'],
    [['check', '.', '--config', '/nowhere.json'], "doesn't exist"],
    [['check', '.', '--site', 'example'], 'an address like'],
    [['check', '.', '--site', 'https://example.com/sub/'], 'subfolder'],
  ])('refuses %j', async (args, message) => {
    const r = await run(args);
    expect(r.code).toBe(2);
    expect(r.err).toContain(message);
  });
  it('needs pages and an address', async () => {
    expect((await run(['check', dir])).err).toContain('no HTML pages');
    put('index.html', '<p>x</p>');
    expect((await run(['check', dir])).err).toContain('--site');
  });
  it.each([
    ['{', 'not valid JSON'],
    ['[]', 'must be an object'],
    ['{"sites":"x"}', '"sites" isn\'t a setting'],
    ['{"rules":{"h2":"off"}}', '"h2" isn\'t a setting'],
    ['{"rules":{"h1":"never"}}', '"error", "warn" or "off"'],
    ['{"rules":1}', '"rules" must be'],
    ['{"robots":1}', '"robots" must be'],
    ['{"name":1}', '"name" must be text'],
    ['{"exclude":"a"}', 'must be a list'],
    ['{"robots":{"block":["a\\nb"]}}', 'line breaks'],
    ['{"ignore":["div > p"]}', 'must be a tag'],
  ])('refuses the config %s', async (config, message) => {
    put('index.html', page('/'));
    put('c.json', config);
    const r = await run(['check', dir, '--config', at('c.json')]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(message);
  });
});
