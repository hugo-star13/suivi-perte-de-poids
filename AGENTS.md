# Repository Guidelines

## Local Verification Commands (CI Parity)

Run the same verification suite executed by the `verify` job in `.github/workflows/ci.yml` before opening or merging changes:

1. **Static, privacy, manifest, service worker precache, and recipe checks** (Python 3.12 + Pillow):
   ```bash
   pip install --quiet pillow
   python tests/verify.py
   ```

2. **ES module unit tests** (Node.js 22):
   ```bash
   node --test tests/logic.test.mjs
   ```

3. **Playwright E2E tests (Desktop & 360px Mobile)**:
   ```bash
   npm install --no-save --silent playwright@1.50.1
   npx playwright install --with-deps chromium
   node tests/e2e.spec.mjs
   ```

## GitHub Pages Deployment

- Production deployments are gated by the `verify` job in `.github/workflows/ci.yml` and only run on `push` to `main` or manual `workflow_dispatch`.
- The `deploy` job stages only runtime PWA files (`.nojekyll`, `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, `assets/`, and `js/`) into `_site/`, matching `sw.js` and `manifest.webmanifest`.
- Do not copy non-runtime files (`tests/`, `package.json`, `README.md`, `.gitignore`, `.github/`, `AGENTS.md`) into the Pages artifact.
- Pin all third-party GitHub Actions in `.github/workflows/` to full 40-character commit SHAs with version comments and keep top-level workflow permissions at `contents: read`.
