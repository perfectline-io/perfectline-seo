import { defineConfig } from 'vitest/config';

// `mode` is 'secrets' under `npm run test:secrets`, the slow tests of the secrets scan.
// A CLI flag rather than an env var so the script runs in any shell, cmd.exe too.
export default defineConfig(({ mode }) => ({
  // Or Vite looks for a PostCSS config and runs it, and that can end the tests early with exit 0.
  css: { postcss: {} },
  test: {
    include: mode === 'secrets' ? ['scripts/**/*.test.ts'] : ['{src,guard}/**/*.test.ts'],
    // The first scan on a machine downloads Gitleaks.
    testTimeout: mode === 'secrets' ? 60_000 : 5_000,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json'],
      include: ['src/**', 'guard/**'],
      // Each main.ts only connects the tested parts to the command line, and the
      // guard's to git and GitHub too.
      exclude: ['**/*.test.ts', 'src/main.ts', 'guard/main.ts', 'guard/types.ts'],
      // Apart, or the guard's tests would make up for missing ones in src.
      thresholds: {
        'src/**': { lines: 95, functions: 95, branches: 88, statements: 95 },
        'guard/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
      },
    },
  },
}));
