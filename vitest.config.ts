import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json'],
      include: ['src/**'],
      // main.ts only hands the command line to cli.ts.
      exclude: ['**/*.test.ts', 'src/main.ts'],
      thresholds: { lines: 95, functions: 95, branches: 88, statements: 95 },
    },
  },
});
