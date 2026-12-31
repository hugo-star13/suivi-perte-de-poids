# Verification & Local Checks

Run the three CI check suites locally before opening or updating a pull request. Each suite mirrors an independent job in `.github/workflows/ci.yml`.

## 1. Static, Privacy, and Recipe Checks (`static`)

Requires Python 3.12+ and Pillow:

```bash
pip install --quiet pillow
python tests/verify.py
```

## 2. ES Module Unit Tests (`unit`)

Requires Node.js 22+:

```bash
node --test tests/logic.test.mjs tests/sw.test.mjs
```

(Also available via `npm test`.)

## 3. Playwright E2E Tests (`e2e`)

Requires Node.js 22+ and Playwright Chromium (desktop `1280x800` and mobile `360x800` flows):

```bash
npm install --no-save --silent playwright@1.50.1
npx playwright install --with-deps chromium
node tests/e2e.spec.mjs
```

## GitHub Pages Deployment

- Production deployments are gated by the `static`, `unit`, and `e2e` jobs in `.github/workflows/ci.yml` and only run on `push` to `main` or manual `workflow_dispatch`.
- The `deploy` job stages only runtime PWA files (`.nojekyll`, `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, `assets/`, and `js/`) into `_site/`, matching `sw.js` and `manifest.webmanifest`.
- Do not copy non-runtime files (`tests/`, `package.json`, `README.md`, `.gitignore`, `.github/`, `AGENTS.md`) into the Pages artifact.
- Pin all third-party GitHub Actions in `.github/workflows/` to full 40-character commit SHAs with version comments and keep top-level workflow permissions at `contents: read`.
