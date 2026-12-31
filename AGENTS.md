# AGENTS.md

Instructions for agents and contributors working in this repository.

## Project Overview

Static PWA (`index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, and native ES modules under `js/`) with no build step or bundler.

## Local Setup

1. Install Python verification dependencies (Python 3.12+):
   ```bash
   pip install -r requirements-dev.txt
   ```
2. Install Node.js test dependencies (Node.js 22+):
   ```bash
   npm ci
   ```
3. Install Playwright Chromium for E2E tests:
   ```bash
   npx playwright install --with-deps chromium
   ```
   (If the Chromium browser binary is already cached in `~/.cache/ms-playwright`, `npx playwright install-deps chromium` installs only the required OS libraries.)

## Verification Commands

Run all three check suites locally before opening or updating a pull request. Each suite mirrors an independent job (`static`, `unit`, `e2e`) in `.github/workflows/ci.yml`:

- Static, manifest/icon, ES module graph, recipe, security, and privacy checks (`static` — `tests/verify.py`):
  ```bash
  npm run test:verify
  ```
- Node ES module unit tests (`unit` — `tests/logic.test.mjs`, `tests/sw.test.mjs`):
  ```bash
  npm test
  ```
- Playwright E2E tests on Desktop (1280×800) and Mobile (360×800) (`e2e` — `tests/e2e.spec.mjs`):
  ```bash
  npm run test:e2e
  ```
- Run all three suites sequentially:
  ```bash
  npm run test:all
  ```

## Local Preview

Native ES modules require an HTTP server (not `file://`):

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/`.

## Repository Guardrails

- **Privacy audit**: `tests/verify.py` scans source files and `README.md` for personal data, emails, tokens, and other forbidden patterns. Keep all edits clear of those patterns.
- **Service Worker precache**: Every `js/*.js` module and required static asset must be listed in `PRECACHE_ASSETS` in `sw.js` using relative `./` paths.
- **ES modules**: Keep the dependency graph under `js/` acyclic and ensure every `getElementById(...)` ID exists in `index.html`.
