# Vendored Barcode Detector Ponyfill

Self-hosted copy of `barcode-detector` and its matching `zxing-wasm` reader binary so the barcode scanner fallback runs completely offline with zero third-party runtime CDN requests.

## Pinned Packages

- **`barcode-detector@2.3.1`** (MIT License)
  - Tarball: `https://registry.npmjs.org/barcode-detector/-/barcode-detector-2.3.1.tgz`
  - npm integrity: `sha512-D9KEtrquS1tmBZduxBZl8qublIKnRrFqD8TAHDYcLCyrHQBo+vitIxmjMJ61LvXjXyAMalOlO7q0Oh/9Rl2PbQ==`
  - Vendored files: `dist/es/pure.js` -> `pure.js`, `LICENSE` -> `LICENSE`

- **`zxing-wasm@1.3.4`** (MIT License, exact dependency of `barcode-detector@2.3.1`)
  - Tarball: `https://registry.npmjs.org/zxing-wasm/-/zxing-wasm-1.3.4.tgz`
  - npm integrity: `sha512-9l0QymyATF19FmI92QHe7Dayb+BUN7P7zFAt5iDgTnUf0dFWokz6GVA/W9EepjW5q8s3e89fIE/7uxpX27yqEQ==`
  - Vendored file: `dist/reader/zxing_reader.wasm` -> `zxing_reader.wasm`

## File SHA-256 Checksums

| File | SHA-256 |
| --- | --- |
| `pure.js` | `675ff91be68fbc05ccf30194131d26e9a862d8efa75e01921645413b6d533884` |
| `zxing_reader.wasm` | `a500766d773a3d4865dd6024385f5cedf28152f4c052c01dff9f6e4e8ccee1ad` |
| `LICENSE` | `fb506e4ade12d7a9efa67c9d76a9a28c8e15d347ca49a69e48e29b40b34ad2ab` |
