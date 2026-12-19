# Rootrun

A hacking puzzle in the browser. Pick codes from a matrix, alternating between row and column, and line up the target sequences in your buffer.

- **run**: the main mode, a roguelike. Breach five companies room by room, build a set of daemons and rack modules, and work around the ICE that changes each matrix.
- **daily**: one puzzle a day, the same for everyone (UTC), three tries.
- **training** and **sprint**: unlimited single matrices, or several against the clock.

Vite + TypeScript, no framework; saves live in the browser. Optional cloud save between devices: [cloud/README.md](cloud/README.md). The repository and the storage keys keep the old name, `bypass`.

What is in the game: [docs/GAME_STATE.md](docs/GAME_STATE.md). Design rules and the idea bank: [docs/DESIGN.md](docs/DESIGN.md) (both in Polish).

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173/bypass/
npm test         # unit tests (src/)
npm run build    # type-check + build to dist/
npm run preview  # serve the built dist/
```

## Deploy (GitHub Pages)

Every push to `main` tests, builds and publishes the site via `.github/workflows/deploy.yml`.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

The site is served at `https://<user>.github.io/bypass/`. If you rename the repository, update `base` in `vite.config.ts` to `/<new-name>/`.
