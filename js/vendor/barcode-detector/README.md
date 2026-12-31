# Vendored `barcode-detector` Ponyfill

This directory contains a pinned, self-hosted copy of the `barcode-detector` ES ponyfill and its companion `zxing-wasm` reader WebAssembly binary so the camera barcode scanner works offline and without loading unverified third-party scripts from a CDN.

## Pinned Versions & Integrity

- **Package**: `barcode-detector@2.3.1` (MIT License)
  - Source file: `dist/es/pure.js` -> `pure.js`
  - npm tarball `dist.shasum`: `91d0d4e3b913d87f94bae5d024b6b9b5cedc420c`
  - npm tarball `dist.integrity`: `sha512-D9KEtrquS1tmBZduxBZl8qublIKnRrFqD8TAHDYcLCyrHQBo+vitIxmjMJ61LvXjXyAMalOlO7q0Oh/9Rl2PbQ==`
  - File SHA-256 (`pure.js`): `675ff91be68fbc05ccf30194131d26e9a862d8efa75e01921645413b6d533884`

- **Companion WASM Package**: `zxing-wasm@1.3.4` (MIT License)
  - Source file: `dist/reader/zxing_reader.wasm` -> `zxing_reader.wasm`
  - npm tarball `dist.shasum`: `4bc45b78dc3594278bb0c24233bfb035ca9efab1`
  - npm tarball `dist.integrity`: `sha512-9l0QymyATF19FmI92QHe7Dayb+BUN7P7zFAt5iDgTnUf0dFWokz6GVA/W9EepjW5q8s3e89fIE/7uxpX27yqEQ==`
  - File SHA-256 (`zxing_reader.wasm`): `a500766d773a3d4865dd6024385f5cedf28152f4c052c01dff9f6e4e8ccee1ad`

## License

Both `barcode-detector` and `zxing-wasm` are licensed under the MIT License (see `LICENSE` in this directory).
