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

## Working on this repo

`npm ci` installs everything and sets up the commit hook. `npm run ci` runs what the hook runs, on the whole repo, and builds the package. GitHub runs the same on every pull request, under the name `Checks`, and adds two slower steps: `npm run test:secrets` tests the secrets scan, and `npm run prove` tries the packed package on a small site. A second check, `Gate guard`, looks at whether the pull request changes the checks themselves.

### The secrets scan

The hook and CI refuse a file that seems to hold a secret, and name the file, the line and the rule, never the value. [Gitleaks](https://github.com/gitleaks/gitleaks) does the search, with its own rules and those in `.gitleaks.toml`. The scan comes from [PerfectLine Gate](https://github.com/perfectline-io/perfectline-gate).

**What it finds.** Keys with the known form of a provider, and long tokens of any provider: 40 or more letters, digits, `_` or `-`, close after the word token, secret or key. The value can stand on the same line, in quotes on the next line, or without quotes after a colon, as `name: value` in YAML. A shorter value can be refused too, by one of Gitleaks' own rules. A file named `.env` or `.env.*` is refused whatever it holds, except a template such as `.env.example`.

**What it misses.** Don't rely on it for these common forms of a long token:

- a pair of `name:` and `value:` on two lines, in YAML or JSON
- a default, as in `${API_TOKEN:-…}`
- a comment line between the name and the value
- only a space before the token, as in `--api-token …`
- another word before it in the same quotes, as in `'Bearer …'`
- a value on the line after `>-` in YAML

It doesn't look at lockfiles, binary files or the Git history, only at what is staged or tracked now.

**The first commit downloads Gitleaks 8.30.1**, 8 MB from GitHub. The script checks it against a checksum and keeps it in `~/.cache/gitleaks`; after that no network is needed. When it can't download it, the commit is refused with one line that says why. Gitleaks is under the [MIT licence](https://github.com/gitleaks/gitleaks/blob/v8.30.1/LICENSE). The scan has only run on Linux: Windows and Mac are untried.

### Let one harmless value through

The scan can stop something that is no secret, such as the commit hash of a model next to the word tokenizer. Skipping the hook doesn't help, because CI finds the value again. Write an exception instead:

1. Look at what the scan printed: `SECRET DETECTED in config/model.json:1 (long-value-beside-a-secret-word)`. In brackets is the rule.
2. Add an exception for that rule, that file and that exact value at the end of `.gitleaks.toml`:

   ```toml
   [[allowlists]]
   description = "The commit of the tokenizer model we use"
   targetRules = ["long-value-beside-a-secret-word"]
   condition = "AND"
   paths = ['''(?:^|/)config/model\.json$''']
   regexes = ['''^0123456789abcdef0123456789abcdef01234567$''']
   ```

3. Stage both files and commit them together. If the scan now names another rule for the same value, such as `generic-api-key`, add it to `targetRules` too, as in `["long-value-beside-a-secret-word", "generic-api-key"]`, then stage and commit again. Most real hashes need both.
4. Open a pull request. `Gate guard` is red, because `.gitleaks.toml` is part of the checks. A person looks at the value and at all four parts of the exception, and allows it as under [Gate guard](#gate-guard). **`Checks` is green with an exception in it, also with a wrong one, and `Gate guard` doesn't say whether it is right. Only the person who looks can tell.**

All four parts have to be there, and the scan doesn't complain when one is missing or too wide:

- Without `targetRules`, Gitleaks skips the whole file, and a real key in it passes.
- Without `condition = "AND"`, the file alone is enough, and so is the value alone in any file.
- Without `paths`, the value passes in every file.
- Without `regexes`, everything that the rule finds in that file passes. Without `^` and `$` around the value, a longer one that contains it passes too.

### Gate guard

`Checks` runs the files of the pull request itself, so a pull request could switch off what would stop it. `Gate guard` runs from `main` instead. It compares the files before and after as text, and runs nothing from the pull request. It comes from [PerfectLine Gate](https://github.com/perfectline-io/perfectline-gate), whose README says what it finds and what it misses.

**It is red until a person allows it** when a pull request does one of these:

- changes `.gitleaks.toml`, `.npmrc` (npm reads it, and it can switch every script off), `npm-shrinkwrap.json`, the hooks, a workflow, `scripts/prove.sh` or the guard
- changes `biome.json`, `tsconfig.json`, `tsconfig.build.json`, `.nvmrc` or a `.gitattributes` in any folder, also when the change makes a rule stricter
- in `package.json`, changes an npm script that was there before, adds one that npm runs before or after it (such as `prelint`), changes a tool's settings, or takes a package from somewhere else than npm
- changes `vitest.config.ts`, unless a coverage floor only goes up
- adds another Biome config or an `.ignore` file in any folder, or changes a `.gitignore` so that it hides a file from the linter
- deletes or skips a test, or makes one check less
- silences a check in the code, with `biome-ignore` or `@ts-ignore` for example

It is also red when it can't find out what the pull request changes. Then there is nothing to allow: open the run under Details and start it again.

**What it doesn't see.** It stays green with each of these, so look for them yourself:

- A changed `package-lock.json`. It can bring in another version of a test tool, or one from another place. Look at that file whenever it changes.
- A source file that Biome skips: in a folder named `build`, larger than 1 MB, or not valid UTF-8.
- Code that the compiler doesn't check: a `.js` file, or a `.ts` file in a new folder outside `src`, `guard` and `scripts` that nothing imports.
- A `.d.ts` file that declares a module without types. Everything imported from that module is then `any`.
- A test, or code, written so that a check finds nothing. Gate's README has examples.

Any other pull request passes without anybody doing anything. `npm run guard` shows the verdict on your commits before you push; it compares them with `origin/main`.

**To allow a change,** somebody with write access looks at it and comments `/allow` with the commit, for example `/allow 1a2b3c4d5e6f`. The red status shows the exact line. It counts for that commit only, so a new push asks again.

A red `Gate guard` stops a merge only where the branch rules require it. It can't tell a person from an agent that uses the person's account.

## Licence

MIT

<!-- Trial of the Gate guard check. Not to be merged. -->
