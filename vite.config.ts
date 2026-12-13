import { defineConfig } from 'vitest/config';

// GitHub Pages serves the site at https://<user>.github.io/<repo>/
export default defineConfig({
  base: '/bypass/',
  // Worktrees hold old copies of the tests and of the balance sim, which would write over this one's results.
  test: { exclude: ['**/node_modules/**', '.claude/**'] },
});
