import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite/Vitest cache goes outside the encrypted vault folder.
  cacheDir: `${process.env.TMPDIR ?? '/tmp'}/vite-freechecque`,
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
