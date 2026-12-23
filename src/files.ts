// The text of robots.txt, sitemap.xml, llms.txt and llms-full.txt.

export interface Entry {
  title: string;
  url: string;
  markdownUrl: string;
  description: string;
  markdown: string;
  modified: string | undefined;
}

export function robotsTxt(
  origin: string,
  sitemap: string,
  o: { disallow: readonly string[]; block: readonly string[] },
): string {
  const everyone = o.disallow.length ? o.disallow.map((p) => `Disallow: ${p}`) : ['Allow: /'];
  const blocked = o.block.flatMap((agent) => [`User-agent: ${agent}`, 'Disallow: /', '']);
  return ['User-agent: *', ...everyone, '', ...blocked, `Sitemap: ${origin}/${sitemap}`, ''].join(
    '\n',
  );
}

const XML: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => XML[c] ?? c);
const unescapeXml = (s: string) =>
  Object.entries(XML)
    .reverse()
    .reduce((t, [char, name]) => t.replaceAll(name, char), s);

/** The day a page says it changed. Nothing is made up when it doesn't say. */
function day(modified: string | undefined): string | undefined {
  const at = modified ? new Date(modified) : undefined;
  return at && !Number.isNaN(at.getTime()) ? at.toISOString().slice(0, 10) : undefined;
}

export function sitemapXml(entries: readonly Pick<Entry, 'url' | 'modified'>[]): string {
  const urls = entries.map((e) => {
    const d = day(e.modified);
    return `  <url><loc>${escapeXml(e.url)}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('')}</urlset>\n`;
}

/** The addresses in a sitemap, and whether they are pages or more sitemaps. */
export function readSitemap(xml: string): { index: boolean; urls: string[] } {
  const text = xml.replace(/<!--[\s\S]*?-->/g, '');
  const urls = [...text.matchAll(/<(?:\w+:)?loc>\s*(?:<!\[CDATA\[)?([^<\]]*)/g)].map((m) =>
    unescapeXml((m[1] ?? '').trim()),
  );
  return {
    index: /<(?:\w+:)?sitemapindex[\s>]/.test(text),
    urls: urls.filter((u) => URL.canParse(u)),
  };
}

/** llms.txt as https://llmstxt.org describes it. */
export function llmsTxt(
  o: { name: string; summary: string | undefined; details: string | undefined },
  entries: readonly Entry[],
): string {
  const links = entries.map((e) => {
    const title = e.title.replace(/[[\]]/g, '\\$&');
    return `- [${title}](${e.markdownUrl})${e.description ? `: ${e.description}` : ''}`;
  });
  const parts = [`# ${o.name}`];
  if (o.summary) parts.push(`> ${o.summary}`);
  if (o.details) parts.push(o.details);
  parts.push(`## Pages\n\n${links.join('\n')}`);
  return `${parts.join('\n\n')}\n`;
}

export function llmsFullTxt(entries: readonly Entry[]): string {
  return `${entries.map((e) => `<!-- ${e.url} -->\n\n${e.markdown.trim()}`).join('\n\n')}\n`;
}
