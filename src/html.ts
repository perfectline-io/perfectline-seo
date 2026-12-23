// Small helpers over parse5, and the one decision everything else depends on:
// which part of a page is its content.

import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';

export type Node = Tree.ChildNode;
export type Element = Tree.Element;
type Parent = Tree.ParentNode;

export const parseHtml = (html: string): Tree.Document => parse(html);

export const isElement = (n: Node): n is Element => 'tagName' in n;
export const isText = (n: Node): n is Tree.TextNode => n.nodeName === '#text';

export function attr(el: Element, name: string): string | undefined {
  return el.attrs.find((a) => a.name === name)?.value;
}

/** Every element below `root`, in document order. */
export function* elements(root: Parent): Generator<Element> {
  for (const child of root.childNodes) {
    if (!isElement(child)) continue;
    yield child;
    yield* elements(child);
  }
}

export function rawText(el: Parent): string {
  return el.childNodes.map((n) => (isText(n) ? n.value : isElement(n) ? rawText(n) : '')).join('');
}

const BLOCKS = new Set(
  (
    'address article aside blockquote body caption center dd details dialog div dl dt fieldset ' +
    'figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr legend li main menu ol p pre ' +
    'search section summary table tbody td tfoot th thead tr ul'
  ).split(' '),
);
export const isBlock = (el: Element): boolean => BLOCKS.has(el.tagName);

// Never text a reader sees as part of the page: code, form fields, embedded media, menus.
const SKIPPED = new Set(
  (
    'script style template noscript head svg math iframe object embed video audio canvas ' +
    'input select textarea datalist nav'
  ).split(' '),
);

export type Ignore = readonly string[];

function matches(el: Element, selector: string): boolean {
  if (selector.startsWith('#')) return attr(el, 'id') === selector.slice(1);
  if (selector.startsWith('.'))
    return (attr(el, 'class') ?? '').split(/\s+/).includes(selector.slice(1));
  return el.tagName === selector.toLowerCase();
}

/** A button that does something ("Copy") isn't content; one that opens a part of the page is. */
function isAction(el: Element): boolean {
  if (el.tagName !== 'button') return false;
  if (attr(el, 'aria-expanded') !== undefined || attr(el, 'aria-controls') !== undefined)
    return false;
  return !(el.parentNode && /^h[1-6]$/.test(el.parentNode.nodeName));
}

/** True for what neither the Markdown nor the comparison looks at. */
export function isSkipped(el: Element, ignore: Ignore): boolean {
  return (
    SKIPPED.has(el.tagName) ||
    isAction(el) ||
    attr(el, 'hidden') !== undefined ||
    attr(el, 'aria-hidden') === 'true' ||
    ignore.some((s) => matches(el, s))
  );
}

function* shown(root: Parent, ignore: Ignore): Generator<Element> {
  for (const child of root.childNodes) {
    if (!isElement(child) || isSkipped(child, ignore)) continue;
    yield child;
    yield* shown(child, ignore);
  }
}

const isLandmark = (el: Element) => el.tagName === 'header' || el.tagName === 'footer';

/**
 * The nodes that hold a page's content: <main>, or without one the body minus
 * its own header and footer. An <h1> outside of that comes first.
 */
export function contentRoots(doc: Tree.Document, ignore: Ignore = []): Element[] {
  const all = [...shown(doc, ignore)];
  const mains = all.filter((e) => e.tagName === 'main' || attr(e, 'role') === 'main');
  const main = mains[0];
  const body = all.find((e) => e.tagName === 'body');
  const roots = main
    ? [main]
    : (body?.childNodes ?? []).length > 0 && body
      ? [{ ...body, childNodes: body.childNodes.filter((n) => !isElement(n) || !isLandmark(n)) }]
      : [];
  const inside = new Set(roots.flatMap((r) => [...elements(r)]));
  const h1 = all.find((e) => e.tagName === 'h1');
  return h1 && !inside.has(h1) ? [h1, ...roots] : roots;
}

/** An absolute form of a link, or undefined when it leads nowhere outside this page. */
export function resolveLink(href: string | undefined, base: string): string | undefined {
  const h = href?.trim();
  if (!h || h.startsWith('#') || /^(javascript|data|blob):/i.test(h)) return undefined;
  return URL.canParse(h, base) ? new URL(h, base).href : undefined;
}
