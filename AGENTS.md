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
npm install --no-save --silent playwright@1.66.1
npx --no-install playwright install --with-deps chromium
node tests/e2e.spec.mjs
```
