# PerfectLine SEO

AI assistants read Markdown more easily than HTML, so more and more sites publish both. Then somebody changes a price on the page, and the Markdown keeps the old one.

PerfectLine SEO gives every page of a built site a Markdown twin, and fails the build when a twin doesn't say what its page says. It also writes `llms.txt`, `llms-full.txt`, `sitemap.xml` and `robots.txt` where they are missing, and checks the basics that search engines and assistants rely on. It works on the folder your build makes, whatever made it, and changes nothing in your pages.

```
$ pl-seo build dist
wrote 0 files
left alone, not made by pl-seo: index.md, sitemap.xml, robots.txt, llms.txt, llms-full.txt
index.md
  error    doesn't say what the page says: 1 word missing ($29), 1 word not on the page ($19); it differs after "It costs"  [markdown-words]
1 page: 1 error, 0 warnings
```

## Use it

With Node 22.18 or newer:

```
npm install --save-dev --save-exact @perfectline-io/seo
npx pl-seo build path/to/your/dist
```

Run it at the end of your build script, so a page and its twin can't drift apart.

| Command               | What it does                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `pl-seo build FOLDER` | Writes what is missing, then checks the folder                                           |
| `pl-seo check FOLDER` | Checks a build folder and changes nothing                                                |
| `pl-seo check URL`    | Checks a live site: its files and the first 20 pages of its sitemap (`--max N` for more) |

`--strict` makes warnings fail too, `--json` prints the result for other programs, `--site URL` gives the site's address when the home page has no canonical link. The exit code is 0 when all is well, 1 when there are problems and 2 when it couldn't run.

Only `check URL` uses the network, and only the site you name.

## What it writes

- **A Markdown twin of every page**, next to it: `about/index.html` gets `about/index.md`. If the page has a `<link rel="alternate" type="text/markdown">`, the twin goes where that points. It holds the content of `<main>`, or of the body without its header and footer.
- **`llms.txt`** with a link to each twin, and **`llms-full.txt`** with all of them in one file.
- **`sitemap.xml`**, unless your framework made one. A date is only given when the page states one (`article:modified_time`).
- **`robots.txt`** that welcomes everyone and names the sitemap.

It leaves out pages marked `noindex`, redirects, error pages and copies whose canonical is another page. It never overwrites a file it didn't make, or one of its own that was edited since: `.pl-seo.json` in the build folder lists what it made.

## How the comparison works

The page and its Markdown are each reduced to their words and links, by separate code, and must match exactly and in order. Numbers, currency, percent signs and decimals count; other punctuation and formatting don't. So it holds for Markdown written by hand or by another tool too.

These parts of a page are not compared and not converted: `<nav>`, scripts, form fields, SVG, embedded media, anything `hidden` or `aria-hidden`, and buttons, except those in a heading or with `aria-expanded` or `aria-controls`, which usually open an answer. Links inside a code block aren't compared, because Markdown can't hold them.

To try the converter on any HTML you have: `node scripts/stress.ts FOLDER`. On the 205 HTML pages in one Ubuntu machine's `/usr/share/doc` (294,792 words, 2026-12-22) it found no difference, after it had shown three bugs that are now fixed.

## What it checks

| Errors                                                                                           | Warnings                                                               |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `markdown-missing`, `markdown-words`, `markdown-links`: no twin, or one that says something else | `markdown-link`: the page doesn't link to its twin                     |
| `lang`, `title`, `h1`, `description`, `alt`, `canonical`: missing                                | `title-length` (10 to 65), `description-length` (50 to 160), `h1-many` |
| `canonical-target`: points at a page that isn't there                                            | `open-graph`: tags missing, or `og:url` isn't the canonical            |
| `json-ld`: structured data that is broken                                                        | `json-ld-missing`: none at all                                         |
| `sitemap`, `robots`, `llms`: the file is missing                                                 | `llms-full`: the file is missing                                       |
| `sitemap-page`: lists a page that isn't there, or lacks one that is                              |                                                                        |
| `robots-blocks`: keeps search engines from a page meant for them                                 | `robots-blocks-ai`: keeps an assistant's search crawler out            |
| `unreachable`: a page of a live site can't be read                                               |                                                                        |

## Settings

All optional, in `pl-seo.config.json` where you run it, or with `--config FILE`. A setting it doesn't know is an error, so a typo can't switch a check off.

```json
{
  "site": "https://example.com",
  "name": "Example",
  "summary": "What the site is, in one line.",
  "details": "More about it, in Markdown, for llms.txt.",
  "ignore": [".cookie-banner", "#newsletter"],
  "exclude": ["drafts/*"],
  "robots": { "disallow": ["/api/"], "block": ["GPTBot"] },
  "rules": { "json-ld-missing": "off", "open-graph": "error" }
}
```

`ignore` takes a tag, a `.class` or an `#id`.

## What it can't do

- It reads HTML as files hold it. Text that only appears after JavaScript runs is invisible to it, as it is to many crawlers.
- It doesn't know your CSS. Text hidden by a stylesheet counts as text, and two words set apart only by CSS (`<span>A</span><span>B</span>`) are one word.
- Sites in a subfolder, such as `example.com/docs`, aren't supported.
- It makes the Markdown available. Whether your server also sends it for `Accept: text/markdown` is up to your host.
- Passing says that the files are there and agree. It doesn't promise a ranking or a citation.

## Licence

MIT
