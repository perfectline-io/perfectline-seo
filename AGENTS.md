# perfectline-seo: rules for every agent and person working here

PerfectLine SEO is a command-line tool, `pl-seo`, published on npm as `@perfectline-io/seo`. What it does stands in `README.md`. This repo is public.

## Exceptions of the secrets scan

- An agent may propose an exception in `.gitleaks.toml`, in a pull request. `README.md` has the steps, under "Let one harmless value through".
- An agent never merges a pull request that adds or changes an exception. A person looks at the value and at all four parts of the exception, and merges it. `Checks` is green with an exception in it, also with a wrong one, so nothing else stops it.
- An agent never skips the scan to get a value in: no `--no-verify`, no `LEFTHOOK=0`, no `LEFTHOOK_EXCLUDE`, and no change to the scan or its rules for that purpose.

## Where the scan comes from

`scripts/hooks/check-secrets.sh`, `.gitleaks.toml` and `scripts/check-secrets.test.ts` are copies, byte for byte, from [PerfectLine Gate](https://github.com/perfectline-io/perfectline-gate), commit 1b268f5. A new or changed rule goes into Gate first and is copied from there; then change the commit named here. Only exceptions are this repo's own: they stand at the end of `.gitleaks.toml`, and an update keeps them.

The comment at the top of the test file says that CI doesn't run these tests. That is so in Gate; here CI does.

## Commands

| Command                | What it does                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm run ci`           | The checks of the hook on the whole repo, and the build. Run it before you hand in a change                 |
| `npm run test:secrets` | Tests the secrets scan, in about 30 seconds. Run it after a change to the scan, its rules or its exceptions |
| `npm run prove`        | Packs the package, installs it in an empty folder and tries it on a small site                              |
