# AGENTS.md

Instructions for developers and coding agents working in `suivi-perte-de-poids`.

## Architecture & Guardrails

- Runtime code (`index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, `js/*.js`) is dependency-free and deployed directly via GitHub Pages without a build or bundling step. Do not add runtime `dependencies` to `package.json`.
- Dev tooling (`@biomejs/biome`, `husky`, `lint-staged`) is strictly under `devDependencies`. Never add dev tooling files to `PRECACHE_ASSETS` in `sw.js`.
- `js/recipes.js` exports JSON literals parsed by `json.loads` in `tests/verify.py`. Formatting is disabled for `js/recipes.js` in `biome.json` to preserve valid JSON syntax while keeping Biome linting active.

## Local Verification Commands (CI Parity)

The commands below match `.github/workflows/ci.yml`. Run them locally before opening or updating a pull request.

### 1. Install dev dependencies (reproducible)

```bash
npm ci
```

This also installs the Husky pre-commit hook via the `prepare` script, which runs `lint-staged` (`npx biome check --error-on-warnings --no-errors-on-unmatched`) on staged JS, MJS, CSS, JSON, and webmanifest files.

### 2. Lint and format checks (CI `lint` job)

```bash
npm run lint
npm run format:check
```

To auto-format tracked files locally:

```bash
npm run format
```

### 3. Static, privacy, recipe & service worker checks (CI `verify` job)

Requires Python 3.12+ and `pillow`:

```bash
pip install --quiet pillow
python tests/verify.py
```

### 4. ES module unit tests (CI `verify` job)

```bash
node --test tests/logic.test.mjs
```

### 5. Playwright E2E tests — Desktop & 360px Mobile (CI `verify` job)

```bash
npm install --no-save --silent playwright@1.50.1
npx playwright install --with-deps chromium
node tests/e2e.spec.mjs
```
