// robots.txt as RFC 9309 reads it: the group for the crawler's own name, else
// the one for *, and the longest matching rule wins, Allow on a tie.

interface Rule {
  allow: boolean;
  path: string;
}
interface Group {
  agents: string[];
  rules: Rule[];
}
export interface Robots {
  groups: Group[];
  sitemaps: string[];
}

export function parseRobots(text: string): Robots {
  const robots: Robots = { groups: [], sitemaps: [] };
  let group: Group | undefined;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const l = raw.replace(/#.*/, '');
    const colon = l.indexOf(':');
    if (colon === -1) continue;
    const key = l.slice(0, colon).trim().toLowerCase();
    const value = l.slice(colon + 1).trim();
    if (key === 'sitemap') {
      if (value) robots.sitemaps.push(value);
    } else if (key === 'user-agent') {
      // Names in a row share the rules that follow them.
      if (!group || group.rules.length > 0) {
        group = { agents: [], rules: [] };
        robots.groups.push(group);
      }
      group.agents.push(value.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && group) {
      group.rules.push({ allow: key === 'allow', path: value });
    }
  }
  return robots;
}

/** Matches a rule's path, where * is any text and a final $ is the end. */
export function pathMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  const first = parts.shift() ?? '';
  if (!path.startsWith(first)) return false;
  let at = first.length;
  const last = anchored ? parts.pop() : undefined;
  for (const part of parts) {
    const found = path.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  if (!anchored) return true;
  if (last === undefined) return at === path.length;
  return path.length - last.length >= at && path.endsWith(last);
}

/** May this crawler read this path (with its query)? */
export function isAllowed(robots: Robots, agent: string, path: string): boolean {
  const name = agent.toLowerCase();
  const named = robots.groups.filter((g) => g.agents.includes(name));
  const groups = named.length ? named : robots.groups.filter((g) => g.agents.includes('*'));
  let best: Rule | undefined;
  for (const rule of groups.flatMap((g) => g.rules)) {
    if (!rule.path || !pathMatches(rule.path, path)) continue;
    const longer = rule.path.length - (best?.path.length ?? -1);
    if (longer > 0 || (longer === 0 && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}
