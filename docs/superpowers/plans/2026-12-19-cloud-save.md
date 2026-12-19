# Cloud save Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** progress and the run in progress move between devices and sites with one save code, without an account.

**Architecture:** one Cloudflare Worker over one D1 table stores the whole backup under the hash of a code, with a revision number. The client compares its own save and the cloud's revision with the last synced state, so it knows which side changed. The dialog is a native `<dialog>` outside the game's own modal.

**Tech Stack:** TypeScript, Vite, vitest, Cloudflare Workers + D1. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-19-cloud-save-design.md`

## Global Constraints
- A failed sync never changes the local save; without `VITE_CLOUD` there are no requests and no link.
- Code: 20 characters of `0-9A-HJKMNP-TV-Z`, sent only in the request body, stored on the server only as SHA-256.
- Server address, account name and author never enter the repository.
- One save is at most 200 000 characters; saves not written for 12 months are removed.
- UI text in English; code comments short and in English. Nothing from `.notes/`, `.claude/`, `.superpowers/`, `.impeccable/` in a commit. No push.

## Review Focus
1. The response to a successful upload is lost: the next sync must see equal content, not a conflict (Task 2).
2. The player makes a move while a download is in flight: it must not be overwritten (Task 2).
3. The cloud returns a malformed save: it is ignored (Task 2).
4. The save was deleted from another device: this device disconnects and keeps its save (Task 2).
5. A code typed in lower case, with spaces, or with O/I/L: accepted (Task 2).

### Task 1: Server
**Files:** create `cloud/worker.js`, `cloud/schema.sql`; test `src/cloud.test.ts`; modify `vite.config.ts` (`test.execArgv: ['--experimental-sqlite']`, so the test runs the real SQL).

**Interfaces, produces:** `POST` with a text/plain JSON body (no CORS preflight), reply always JSON:
- `{op:'get',code}` → 200 `{rev,v,data,at}` or 404
- `{op:'put',code,base,v,data}` → 200 `{rev,at}`; 409 `{rev,v,data,at}` when `base` is stale or the stored `v` is higher; 404 when the save is gone; 413 over the limit. `base: 0` creates.
- `{op:'del',code}` → 200
- 400 for a bad code or body, 405 for another method

- [ ] Tests: create/get/update; stale base; lower `v`; delete; wrong input; the code itself is not in the table; a create removes saves older than 12 months
- [ ] Implement, run `npx vitest run --dir src src/cloud.test.ts`, commit

### Task 2: Sync
**Files:** create `src/cloud.ts`; modify `src/storage.ts` (`backupData()`, `backupText(data)`, rollback in `restoreBackup`), `src/storage.test.ts`; test `src/cloud.test.ts`.

**Interfaces, produces:**
- `SAVE_V = 1`; `type Data = Record<string, string>`; `interface Remote { rev: number; v: number; data: Data; at: number }`
- `type Result = { s: 'off' | 'ok' | 'offline' | 'old' | 'gone' | 'reload' } | { s: 'choose'; code: string; remote: Remote }`
- `link(): { code: string; rev: number; synced: string; at?: number } | null`, stored under `bypass-cloud`
- `sync(pull: boolean)`, `turnOn()`, `connect(code)`, `keepLocal(code, remote)`, `keepCloud(code, remote)`: `Promise<Result>`; `disconnect(): void`; `deleteCloud(): Promise<boolean>`; `cleanCode(s): string | null`; `showCode(code): string`
- Calls run one after another. `connect` stores the code only once the save is settled.

- [ ] Tests against the real worker with two fake devices: every row of the spec's sync table, older game version, offline, failed restore, the five Review Focus lines, the code is not in the export file
- [ ] Test `content ids`: a hash of the ids of companies, entries, ICE, daemons, items, payloads, blocks and tickets pinned beside `SAVE_V`
- [ ] Implement, run the tests, commit

### Task 3: Dialog
**Files:** create `src/cloudUi.ts`; modify `index.html` (link), `src/main.ts` (`initCloud()`), `src/style.css`, `src/ui.ts` (comment at `RUN_V`), `.github/workflows/deploy.yml` (`VITE_CLOUD` from `secrets.CLOUD_URL`), `.gitignore` (`.env.local`).

- [ ] Link hidden without `VITE_CLOUD`; texts `cloud save`, `cloud save · offline`, `cloud save · choose`, `cloud save · old version`
- [ ] Sync on start, on tab shown (pull), on tab hidden and every 30 s (push only); after `choose` or `old` no more until reload or the player's choice
- [ ] The choice opens by itself only on start
- [ ] `npm test`, `npm run build`, commit

### Task 4: Check in browsers and document
- [ ] Local server: the real worker over SQLite; two origins as two devices; a run in mid-matrix goes both ways; conflict, offline, export and import
- [ ] `cloud/README.md`: Cloudflare setup steps; one section in `docs/GAME_STATE.md`; README line about the backend; commit
