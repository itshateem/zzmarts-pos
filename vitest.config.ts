import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Native modules and a shared SQLite file do not appreciate parallel workers.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
});
