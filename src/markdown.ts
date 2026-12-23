// HTML to Markdown for a page's content. It drops only what html.ts skips:
// anything else it doesn't know keeps its text. twin.ts checks the result.

import {
  attr,
  type Element,
  elements,
  type Ignore,
  isBlock,
  isElement,
  isSkipped,
  isText,
  type Node,
  resolveLink,
} from './html.ts';

interface Context {
  base: string;
  ignore: Ignore;
  /** A link around whole blocks (a card): the first line of text gets it. */
  link: string | undefined;
  /** Inside <code>: text becomes code spans, so a link around some of it can stay. */
  code?: boolean;
}

const BREAK = '\u0000';

/** Escapes what Markdown would read as formatting. */
export function escapeText(s: string): string {
  return s
    .replace(/[\\`*[\]<~]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/&(?=#?\w+;)/g, '\\&');
}

function escapeLineStart(s: string): string {
  return s.replace(/^([#>+=-])/, '\\$1').replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2');
}

function codeSpan(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const longest = Math.max(0, ...[...t.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(longest + 1);
  const pad = t.startsWith('`') || t.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${t}${pad}${ticks}`;
}

/** Puts marks around text, leaving the spaces at its ends outside. */
function wrap(inner: string, before: string, after: string): string {
  const text = inner.trim();
  if (!text) return inner;
  const lead = /^\s/.test(inner) ? ' ' : '';
  const trail = /\s$/.test(inner) ? ' ' : '';
  return `${lead}${before}${text}${after}${trail}`;
}

const MARKS: Record<string, string> = {
  strong: '**',
  b: '**',
  em: '*',
  i: '*',
  del: '~~',
  s: '~~',
};

const linkTarget = (url: string) =>
  url.replaceAll('(', '%28').replaceAll(')', '%29').replaceAll(' ', '%20');

function inlineElement(el: Element, ctx: Context): string {
  const tag = el.tagName;
  if (tag === 'br') return BREAK;
  if (tag === 'img') {
    const alt = (attr(el, 'alt') ?? '').trim();
    const src = resolveLink(attr(el, 'src'), ctx.base);
    if (!alt) return '';
    return src ? `![${escapeText(alt)}](${linkTarget(src)})` : escapeText(alt);
  }
  if (!ctx.code && (tag === 'code' || tag === 'kbd' || tag === 'samp')) {
    const linked = [...elements(el)].some((e) => e.tagName === 'a');
    return linked
      ? inline(el.childNodes, { ...ctx, code: true })
      : codeSpan(shownText(el, ctx.ignore));
  }
  const inner = inline(el.childNodes, ctx);
  const oneLine = inner.replaceAll(BREAK, ' ');
  if (tag === 'a') {
    const url = resolveLink(attr(el, 'href'), ctx.base);
    return url ? wrap(oneLine, '[', `](${linkTarget(url)})`) : inner;
  }
  const mark = MARKS[tag];
  if (mark && !ctx.code) return wrap(oneLine, mark, mark);
  return isBlock(el) ? ` ${inner} ` : inner;
}

function shownText(el: Element, ignore: Ignore): string {
  return el.childNodes
    .map((n) => {
      if (isText(n)) return n.value;
      if (!isElement(n) || isSkipped(n, ignore)) return '';
      return n.tagName === 'br' ? '\n' : shownText(n, ignore);
    })
    .join('');
}

function inline(nodes: readonly Node[], ctx: Context): string {
  return nodes
    .map((n) => {
      if (isText(n)) {
        const text = n.value.replaceAll(BREAK, '');
        return ctx.code
          ? wrap(text, '', '').replace(/\S(?:[\s\S]*\S)?/, codeSpan)
          : escapeText(text);
      }
      return isElement(n) && !isSkipped(n, ctx.ignore) ? inlineElement(n, ctx) : '';
    })
    .join('');
}

/** One line of text; `breaks` says whether <br> may stay a line break. */
function line(nodes: readonly Node[], ctx: Context, breaks = false): string {
  const parts = inline(nodes, ctx)
    .split(BREAK)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const text = breaks && !ctx.link ? parts.map(escapeLineStart).join('\\\n') : parts.join(' ');
  if (!text || !ctx.link) return text;
  const url = ctx.link;
  ctx.link = undefined;
  return `[${text}](${linkTarget(url)})`;
}

function hasBlocks(el: Element): boolean {
  for (const e of elements(el)) if (isBlock(e)) return true;
  return false;
}

const indent = (s: string, by: string) => s.replace(/\n(?!\n|$)/g, `\n${by}`);

function list(el: Element, ctx: Context): string[] {
  let n = Number.parseInt(attr(el, 'start') ?? '1', 10) || 1;
  const out: string[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length) out.push(items.join('\n'));
    items = [];
  };
  for (const child of el.childNodes) {
    if (isElement(child) && child.tagName === 'li' && !isSkipped(child, ctx.ignore)) {
      const marker = el.tagName === 'ol' ? `${n}. ` : '- ';
      n += 1;
      const body = blocks(child.childNodes, ctx);
      if (body.length === 0) continue;
      const tight = body.every((b, i) => i === 0 || /^(- |\d+\. )/.test(b));
      items.push(marker + indent(body.join(tight ? '\n' : '\n\n'), ' '.repeat(marker.length)));
      continue;
    }
    // Not allowed in a list, but browsers show it, in this place.
    const stray = blocks([child], ctx);
    if (stray.length) flush();
    out.push(...stray);
  }
  flush();
  return out;
}

function codeBlock(el: Element, ctx: Context): string[] {
  const text = shownText(el, ctx.ignore).replace(/^\n/, '').trimEnd();
  if (!text) return [];
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const classes = [el, ...elements(el)].map((e) => attr(e, 'class') ?? '').join(' ');
  const language = /(?:^|\s)(?:language|lang)-([\w+#-]+)/.exec(classes)?.[1] ?? '';
  return [`${fence}${language}\n${text}\n${fence}`];
}

function table(el: Element, ctx: Context): string[] {
  const own = [...elements(el)].filter((e) => !isSkipped(e, ctx.ignore));
  const caption = own.find((e) => e.tagName === 'caption');
  const rows = tableRows(el, ctx.ignore).map((tr) => {
    const cells = tr.childNodes.filter(isElement).filter((c) => !isSkipped(c, ctx.ignore));
    return {
      header: cells.length > 0 && cells.every((c) => c.tagName === 'th'),
      cells: cells.flatMap((c) => {
        const span = Math.min(Number.parseInt(attr(c, 'colspan') ?? '1', 10) || 1, 50);
        const text = line(c.childNodes, ctx).replace(/\|/g, '\\|');
        return [text, ...Array<string>(span - 1).fill('')];
      }),
    };
  });
  const width = Math.max(0, ...rows.map((r) => r.cells.length));
  const out = caption ? blocks(caption.childNodes, ctx) : [];
  if (width === 0) return out;
  const show = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  const head = rows[0]?.header ? rows.shift() : undefined;
  const rule = `|${' --- |'.repeat(width)}`;
  out.push([show(head?.cells ?? []), rule, ...rows.map((r) => show(r.cells))].join('\n'));
  return out;
}

/** The rows of this table, not those of a table inside a cell. */
function tableRows(el: Element, ignore: Ignore): Element[] {
  return el.childNodes.filter(isElement).flatMap((c) => {
    if (isSkipped(c, ignore)) return [];
    if (c.tagName === 'tr') return [c];
    return /^t(head|body|foot)$/.test(c.tagName) ? tableRows(c, ignore) : [];
  });
}

function blockElement(el: Element, ctx: Context): string[] {
  const tag = el.tagName;
  if (/^h[1-6]$/.test(tag)) {
    const text = line(el.childNodes, ctx);
    return text ? [`${'#'.repeat(Number(tag[1]))} ${text}`] : [];
  }
  if (tag === 'hr') return ['---'];
  if (tag === 'pre') return codeBlock(el, ctx);
  if (tag === 'ul' || tag === 'ol' || tag === 'menu') return list(el, ctx);
  if (tag === 'table') return table(el, ctx);
  if (tag === 'blockquote') {
    const inner = blocks(el.childNodes, ctx).join('\n\n');
    return inner ? [inner.replace(/^/gm, '> ').replace(/ +$/gm, '')] : [];
  }
  if (tag === 'dt' || tag === 'summary') {
    if (!hasBlocks(el)) {
      const text = line(el.childNodes, ctx);
      return text ? [`**${text.replaceAll('**', '')}**`] : [];
    }
  }
  if (tag === 'a') {
    const url = resolveLink(attr(el, 'href'), ctx.base);
    const inner = { ...ctx, link: url ?? ctx.link };
    return blocks(el.childNodes, inner);
  }
  return blocks(el.childNodes, ctx);
}

/** Splits nodes into blocks: runs of inline content become paragraphs. */
function blocks(nodes: readonly Node[], ctx: Context): string[] {
  const out: string[] = [];
  let run: Node[] = [];
  const flush = () => {
    const text = line(run, ctx, true);
    run = [];
    if (text) out.push(text);
  };
  for (const n of nodes) {
    if (isElement(n) && isSkipped(n, ctx.ignore)) continue;
    if (isElement(n) && (isBlock(n) || hasBlocks(n))) {
      flush();
      out.push(...blockElement(n, ctx));
    } else {
      run.push(n);
    }
  }
  flush();
  return out;
}

export function toMarkdown(roots: readonly Element[], base: string, ignore: Ignore = []): string {
  const out = roots.flatMap((r) => blocks([r], { base, ignore, link: undefined }));
  return out.length ? `${out.join('\n\n')}\n` : '';
}
