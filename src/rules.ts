// Every rule, with how serious it is unless the config says otherwise. An error
// is something broken or missing; a warning is advice a site may have reasons to ignore.

export const RULES = {
  lang: 'error',
  title: 'error',
  'title-length': 'warn',
  h1: 'error',
  'h1-many': 'warn',
  description: 'error',
  'description-length': 'warn',
  alt: 'error',
  canonical: 'error',
  'canonical-target': 'error',
  'json-ld': 'error',
  'json-ld-missing': 'warn',
  'open-graph': 'warn',
  'markdown-missing': 'error',
  'markdown-link': 'warn',
  'markdown-words': 'error',
  'markdown-links': 'error',
  robots: 'error',
  'robots-blocks': 'error',
  'robots-blocks-ai': 'warn',
  sitemap: 'error',
  'sitemap-page': 'error',
  llms: 'error',
  'llms-full': 'warn',
  unreachable: 'error',
} as const;

export type RuleId = keyof typeof RULES;

export interface Finding {
  rule: RuleId;
  /** The file or URL it is about. */
  where: string;
  message: string;
}
