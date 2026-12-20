import { defineConfig } from 'vitest/config';

// GitHub Pages serves the site at https://<user>.github.io/<repo>/
export default defineConfig({
  base: '/bypass/',
  define: { 'import.meta.env.VITE_BUILD': JSON.stringify(new Date().toISOString()) }, // shown in the page footer
  // Worktrees hold old copies of the tests and of the balance sim, which would write over this one's results.
  // SQLite runs the cloud save server's real queries in its test; Node before 22.13 needs the flag.
  test: { exclude: ['**/node_modules/**', '.claude/**'], execArgv: ['--experimental-sqlite'] },
});
