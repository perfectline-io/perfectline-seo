// Does the Markdown say what the page says? Both are reduced to words and
// links and compared. The reading here is separate from markdown.ts on
// purpose, so a mistake in the converter shows up instead of agreeing with itself.

import {
  attr,
  type Element,
  type Ignore,
  isBlock,
  isElement,
  isSkipped,
  isText,
  resolveLink,
} from './html.ts';

export interface Said {
  words: string[];
  links: Set<string>;
}

/**
 * Letters, digits, currency and percent signs count, and so do a sign before a
 * number and the point or comma inside one. Other punctuation doesn't.
 */
export function toWords(text: string): string[] {
  return text
    .normalize('NFKC')
    .replace(/\u2212/g, '-')
    .split(/\s+/)
    .map((w) =>
      w.replace(/[^\p{L}\p{N}\p{M}\p{Sc}%°]/gu, (c, at: number) => {
        const next = /\d/.test(w[at + 1] ?? '');
        if ((c === '-' || c === '+') && next && !/[\p{L}\p{N}]/u.test(w[at - 1] ?? '')) return c;
        return /[.,:]/.test(c) && next && /\d/.test(w[at - 1] ?? '') ? c : '';
      }),
    )
    .filter(Boolean);
}

export function pageSays(roots: readonly Element[], base: string, ignore: Ignore = []): Said {
  const links = new Set<string>();
  let text = '';
  const walk = (el: Element, inPre: boolean) => {
    if (isSkipped(el, ignore)) return;
    const gap = isBlock(el) || el.tagName === 'br' ? ' ' : '';
    text += gap;
    if (el.tagName === 'img') text += attr(el, 'alt') ?? '';
    const before = text.length;
    for (const n of el.childNodes) {
      if (isText(n)) text += n.value;
      else if (isElement(n)) walk(n, inPre || el.tagName === 'pre');
    }
    const url = el.tagName === 'a' ? resolveLink(attr(el, 'href'), base) : undefined;
    // Markdown can't link inside a code block, and a link with nothing to read in it
    // (an icon) has no words to hang it on.
    if (url && !inPre && toWords(text.slice(before)).length > 0) links.add(url);
    text += gap;
  };
  for (const root of roots) {
    walk(root, false);
    text += ' ';
  }
  return { words: toWords(text), links };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

// Private-use characters stand in for what is set aside; no page says anything with them.
const ASIDE = 0xe000;

function readInline(s: string, base: string, links: Set<string>): string {
  // Code spans and escaped characters go first: nothing in them is formatting.
  // Marks are taken out last, or `*n*-1` would have its minus after a mark and the page's after a letter.
  const kept: string[] = [];
  const keep = (t: string) => {
    if (kept.length >= 6400) return t;
    kept.push(t);
    return String.fromCharCode(ASIDE + kept.length - 1);
  };
  return s
    .replace(/[\ue000-\uf8ff]/g, '')
    .replace(
      /\\([!-/:-@[-`{-~])|(?<!`)(`+)(?!`)([^`]|[^`][\s\S]*?[^`])\2(?!`)/g,
      (_, escaped?: string, _ticks?: string, code?: string) => keep(escaped ?? code ?? ''),
    )
    .replace(/<((?:https?|mailto):[^\s>]+)>/g, (_, url: string) => {
      links.add(url);
      return keep(url);
    })
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\(([^)\s]*)[^)]*\)/g, (_, label: string, href: string) => {
      const url = resolveLink(href, base);
      if (url) links.add(url);
      return label;
    })
    .replace(/\*|~~|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '')
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/[\ue000-\uf8ff]/g, (c) => kept[c.charCodeAt(0) - ASIDE] ?? '');
}

export function markdownSays(markdown: string, base: string): Said {
  const links = new Set<string>();
  const out: string[] = [];
  let paragraph: string[] = [];
  let fence = '';
  const flush = () => {
    if (paragraph.length) out.push(readInline(paragraph.join('\n'), base, links));
    paragraph = [];
  };
  const body = markdown.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  for (const raw of body.split(/\r?\n/)) {
    const l = raw.replace(/^(\s*>)+ ?/, '');
    if (fence) {
      if (l.trim().startsWith(fence) && /^(`+|~+)$/.test(l.trim())) fence = '';
      else out.push(l);
      continue;
    }
    const cells = /^\s*\|/.test(l) ? l.replace(/(?<!\\)\|/g, ' | ') : l;
    const inner = cells.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)+/, '');
    const open = /^\s*(`{3,}|~{3,})[^`]*$/.exec(inner)?.[1];
    if (open || !inner.trim() || inner !== cells) flush();
    if (open) fence = open;
    else if (!/^\s*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/.test(inner))
      paragraph.push(inner.replace(/^\s*#{1,6}\s+/, ''));
  }
  flush();
  return { words: toWords(out.join('\n')), links };
}

function without(a: readonly string[], b: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const w of b) left.set(w, (left.get(w) ?? 0) + 1);
  return a.filter((w) => {
    const n = left.get(w) ?? 0;
    left.set(w, n - 1);
    return n <= 0;
  });
}

const sample = (items: readonly string[]) =>
  items.slice(0, 8).join(' ') + (items.length > 8 ? ' …' : '');

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What differs in the words, in one sentence, or undefined when nothing does. */
export function wordDifference(page: Said, twin: Said): string | undefined {
  const at = page.words.findIndex((w, i) => w !== twin.words[i]);
  if (at === -1 && page.words.length === twin.words.length) return undefined;
  const missing = without(page.words, twin.words);
  const added = without(twin.words, page.words);
  const parts: string[] = [];
  if (missing.length) parts.push(`${count(missing.length, 'word')} missing (${sample(missing)})`);
  if (added.length) parts.push(`${count(added.length, 'word')} not on the page (${sample(added)})`);
  if (!parts.length) parts.push('the same words in another order');
  const from = at === -1 ? page.words.length : at;
  const context = page.words.slice(Math.max(0, from - 4), from).join(' ');
  return `${parts.join(', ')}; it differs ${context ? `after "${context}"` : 'from the start'}`;
}

/** One form for the addresses of one page: Markdown may link to Markdown, as a.md for a.html. */
function samePage(link: string): string {
  const url = new URL(link);
  url.pathname = url.pathname
    .replace(/\/index\.(html|md)$/, '/')
    .replace(/(?<=[^/])(\.(html|md)|\/)$/, '');
  return url.href.replaceAll('(', '%28').replaceAll(')', '%29').replaceAll(' ', '%20');
}

export function linkDifference(page: Said, twin: Said): string | undefined {
  const norm = (s: Set<string>) => new Set([...s].map(samePage));
  const [p, t] = [norm(page.links), norm(twin.links)];
  const missing = [...p].filter((u) => !t.has(u));
  const added = [...t].filter((u) => !p.has(u));
  const parts: string[] = [];
  if (missing.length) parts.push(`${count(missing.length, 'link')} missing (${missing[0]})`);
  if (added.length) parts.push(`${count(added.length, 'link')} not on the page (${added[0]})`);
  return parts.length ? parts.join(', ') : undefined;
}
