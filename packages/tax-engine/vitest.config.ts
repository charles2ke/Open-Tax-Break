import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  resolve: {
    alias: { '@tax-break/tax-engine': resolve(__dirname, 'src/index.ts') },
  },
  test: {
    include: ['test/**/*.test.ts'],
    globals: false,
  },
});
