# perfectline-seo: rules for every agent and person working here

PerfectLine SEO is a command-line tool, `pl-seo`, published on npm as `@perfectline-io/seo`. What it does stands in `README.md`. This repo is public.

## Changes to the checks

- `Gate guard` is red on a pull request that changes what is checked, until a person allows it. `README.md` says what that covers, under "Gate guard". See it before you push: commit, then `npm run guard`.
- An agent never comments `/allow` and never sets the status `Gate guard` itself, also when its account could. When the change is needed, say what it changes and why, and leave the `/allow` to a person.
- `Checks` is green with a weaker check in it. It doesn't replace the guard.

## Exceptions of the secrets scan

- An agent may propose an exception in `.gitleaks.toml`, in a pull request. `README.md` has the steps, under "Let one harmless value through".
- `Gate guard` is red with an exception in the pull request. A person looks at the value and at all four parts of the exception, then allows it. The guard doesn't say whether an exception is right, and `Checks` is green with a wrong one too.
- An agent never merges a pull request that adds or changes an exception before a person has allowed it.
- An agent never skips the scan to get a value in: no `--no-verify`, no `LEFTHOOK=0`, no `LEFTHOOK_EXCLUDE`, and no change to the scan or its rules for that purpose.

## Where the scan comes from

`scripts/hooks/check-secrets.sh`, `.gitleaks.toml` and `scripts/check-secrets.test.ts` are copies, byte for byte, from [PerfectLine Gate](https://github.com/perfectline-io/perfectline-gate), commit 1b268f5. A new or changed rule goes into Gate first and is copied from there; then change the commit named here. Only exceptions are this repo's own: they stand at the end of `.gitleaks.toml`, and an update keeps them.

The comment at the top of the test file says that CI doesn't run these tests. That is so in Gate; here CI does.

## Where Gate guard comes from

`guard/` is a copy from the same commit of Gate, 1b268f5, without the job that runs old tests against new code (`old-tests.ts`, `run-old-tests.ts` and `old-tests.test.ts`). One file differs from Gate's: `guard/details.test.ts` leaves out the `protected` list of this repo, because its cases about `biome.json` fail when that file is protected; keep this until Gate has it too. Fix a fault of the guard in Gate and copy it again. What this repo adds is `guard/this-repo.test.ts` and the last step of `.github/workflows/gate-guard.yml`, which makes the pull request red when the guard fails; an update keeps both. Which files need a person beside the guard's own list stands in `guard.config.json`. Keep `tests` there the same as `include` in `vitest.config.ts`.

## Commands

| Command                | What it does                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm run ci`           | The checks of the hook on the whole repo, and the build. Run it before you hand in a change                 |
| `npm run test:secrets` | Tests the secrets scan, in about 30 seconds. Run it after a change to the scan, its rules or its exceptions |
| `npm run guard`        | Says whether your commits change the checks, compared with `origin/main`                                    |
| `npm run prove`        | Packs the package, installs it in an empty folder and tries it on a small site                              |
