import hashlib
import json
import re
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def read_text(path: Path) -> str:
    data = path.read_bytes()
    assert b"\xef\xbf\xbd" not in data, f"Replacement char in {path}"
    txt = data.decode("utf-8").replace("\r\n", "\n")
    assert "piÃ" not in txt, f"Mojibake detected in {path}"
    assert "?tapes" not in txt and "coch?es" not in txt, f"Corrupted accents in {path}"
    bad_ctrl = [(i, ord(c)) for i, c in enumerate(txt) if ord(c) < 32 and c not in "\n\r\t"]
    assert not bad_ctrl, f"Unexpected control chars in {path}: {bad_ctrl}"
    return txt


def check_js_delimiters(js: str, label: str):
    i = 0
    n = len(js)
    stack = []
    pairs = {"{": "}", "(": ")", "[": "]"}
    closers = {v: k for k, v in pairs.items()}
    in_str = None
    in_line_comment = False
    in_block_comment = False
    line_no = 1
    while i < n:
        ch = js[i]
        nxt = js[i + 1] if i + 1 < n else ""
        if ch == "\n":
            line_no += 1
            in_line_comment = False
            i += 1
            continue
        if in_line_comment:
            i += 1
            continue
        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if in_str == "`" and ch == "$" and nxt == "{":
                stack.append(("${", line_no))
                in_str = None
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch == "/" and nxt == "/":
            in_line_comment = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch == "/" and nxt not in ("/", "*"):
            prev = js[:i].rstrip()
            if prev and prev[-1] in "=(:,[!?;{&|":
                i += 1
                while i < n:
                    if js[i] == "\\":
                        i += 2
                        continue
                    if js[i] == "/":
                        i += 1
                        while i < n and js[i].isalpha():
                            i += 1
                        break
                    if js[i] == "\n":
                        break
                    i += 1
                continue
        if ch in ('"', "'", "`"):
            in_str = ch
            i += 1
            continue
        if ch in pairs:
            stack.append((ch, line_no))
        elif ch in closers:
            assert stack, f"[{label}] Unmatched {ch} at line {line_no}"
            top, tline = stack[-1]
            if ch == "}" and top == "${":
                stack.pop()
                in_str = "`"
                i += 1
                continue
            assert top == closers[ch], f"[{label}] Mismatch {top} (line {tline}) vs {ch} (line {line_no})"
            stack.pop()
        i += 1
    assert not stack, f"[{label}] Unclosed delimiters: {stack}"


# 1. Validate manifest.webmanifest & PNG icon dimensions
manifest = json.loads(read_text(ROOT / "manifest.webmanifest"))
assert manifest["start_url"] == "./" and manifest["scope"] == "./"
expected_pngs = {
    "assets/icon-180.png": (180, 180),
    "assets/icon-192.png": (192, 192),
    "assets/icon-512.png": (512, 512),
    "assets/icon-maskable-512.png": (512, 512),
}
for rel, dims in expected_pngs.items():
    p = ROOT / rel
    assert p.exists(), f"Missing PNG icon: {rel}"
    with Image.open(p) as im:
        assert im.size == dims, f"Icon {rel} size {im.size} != {dims}"
for icon in manifest["icons"]:
    assert not icon["src"].startswith("/"), f"Absolute icon src: {icon['src']}"
    assert (ROOT / icon["src"]).exists(), f"Missing manifest icon: {icon['src']}"
print("MANIFEST & PNG ICONS: OK")

# 2. Validate index.html, CSS, relative paths & single shopping copy button
html = read_text(ROOT / "index.html")
css = read_text(ROOT / "styles.css")
sw = read_text(ROOT / "sw.js")
readme = read_text(ROOT / "README.md")

assert '<script type="module" src="js/app.js"></script>' in html
assert '<link rel="stylesheet" href="styles.css" />' in html
assert "prefers-color-scheme: dark" in css
assert "#9a4607" in css and "#b91c1c" in css and "chart-scroll" in css
assert "foodSearchGrams" not in html
assert 'id="copyJsonBtn"' in html
assert "Copier la liste" not in html

def parse_css_vars(block: str) -> dict[str, str]:
    return {
        name.strip(): val.strip()
        for name, val in re.findall(r"(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);", block)
    }


def extract_media_block(css_text: str, media_query: str) -> str:
    m = re.search(rf"@media\s*\(\s*{re.escape(media_query)}\s*\)\s*\{{", css_text)
    assert m, f"@media ({media_query}) block not found in styles.css"
    depth = 1
    i = m.end()
    while i < len(css_text) and depth > 0:
        if css_text[i] == "{":
            depth += 1
        elif css_text[i] == "}":
            depth -= 1
        i += 1
    assert depth == 0, f"Unclosed @media ({media_query}) block in styles.css"
    return css_text[m.end():i - 1]


def relative_luminance(hex_color: str) -> float:
    h = hex_color.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    assert len(h) == 6 and re.fullmatch(r"[0-9a-fA-F]{6}", h), f"Invalid hex color: {hex_color}"
    r, g, b = (int(h[idx:idx + 2], 16) / 255.0 for idx in (0, 2, 4))

    def linearize(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)


def contrast_ratio(fg_hex: str, bg_hex: str) -> float:
    l1 = relative_luminance(fg_hex)
    l2 = relative_luminance(bg_hex)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def check_css_contrast(css_text: str):
    css_text = re.sub(r"/\*.*?\*/", "", css_text, flags=re.S)
    m_root = re.search(r"(?:^|\n):root\s*\{([^}]*)\}", css_text)
    assert m_root, ":root block not found in styles.css"
    light_vars = parse_css_vars(m_root.group(1))

    m_dark = re.search(r'(?:^|\n)\[data-theme="dark"\]\s*\{([^}]*)\}', css_text)
    assert m_dark, '[data-theme="dark"] block not found in styles.css'
    dark_vars = parse_css_vars(m_dark.group(1))

    media_dark_body = extract_media_block(css_text, "prefers-color-scheme: dark")
    m_media_root = re.search(r':root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}', media_dark_body)
    assert m_media_root, ':root:not([data-theme="light"]) block not found in @media (prefers-color-scheme: dark)'
    media_dark_vars = parse_css_vars(m_media_root.group(1))

    assert dark_vars == media_dark_vars, (
        "Dark theme tokens diverged between [data-theme=\"dark\"] and @media (prefers-color-scheme: dark): "
        f"{dark_vars} != {media_dark_vars}"
    )

    border_tokens = ("--border-control",)
    border_bgs = ("--surface", "--surface-2", "--bg")
    text_tokens = ("--text", "--muted", "--accent", "--protein", "--fat", "--carb", "--danger")
    text_bgs = ("--surface", "--surface-2")

    for theme_name, tokens in (("light", light_vars), ("dark", dark_vars)):
        for border_tok in border_tokens:
            for bg in border_bgs:
                ratio = contrast_ratio(tokens[border_tok], tokens[bg])
                assert ratio >= 3.0, (
                    f"[{theme_name}] {border_tok} ({tokens[border_tok]}) on {bg} ({tokens[bg]}) "
                    f"contrast {ratio:.2f}:1 < 3.0:1 (WCAG 1.4.11)"
                )
        for fg in text_tokens:
            for bg in text_bgs:
                ratio = contrast_ratio(tokens[fg], tokens[bg])
                assert ratio >= 4.5, (
                    f"[{theme_name}] {fg} ({tokens[fg]}) on {bg} ({tokens[bg]}) "
                    f"contrast {ratio:.2f}:1 < 4.5:1 (WCAG 1.4.3)"
                )


for attr in re.findall(r'(?:href|src)="([^"]+)"', html):
    assert not attr.startswith("/"), f"Absolute path in index.html: {attr}"
    if not attr.startswith(("http", "#", "data:")):
        assert (ROOT / attr).exists(), f"Missing HTML asset: {attr}"
check_css_contrast(css)
print("HTML, CSS, CONTRAST & PATHS: OK")

# 3. Validate JS files, delimiters, imports/exports & cycle check
js_files = sorted((ROOT / "js").glob("*.js"))
assert len(js_files) >= 10, f"Expected >= 10 js modules, found {len(js_files)}"
js_texts = {}
exports_map = {}
deps_map = {}
all_js_ids = set()

for f in js_files:
    txt = read_text(f)
    check_js_delimiters(txt, f.name)
    js_texts[f.name] = txt
    all_js_ids.update(re.findall(r'getElementById\("([^"]+)"\)', txt))

    exps = set(re.findall(r'export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)', txt))
    exps.update(re.findall(r'export\s+(?:const|let|var)\s+([A-Za-z0-9_]+)', txt))
    exports_map[f.name] = exps
    deps_map[f.name] = []

check_js_delimiters(sw, "sw.js")

for f in js_files:
    txt = js_texts[f.name]
    for imp_block, target in re.findall(r'import\s+\{([^}]+)\}\s+from\s+"(\./[^"]+)"', txt, re.S):
        tname = target[2:]
        assert tname in exports_map, f"[{f.name}] Missing module {target}"
        deps_map[f.name].append(tname)
        for raw_sym in imp_block.split(","):
            sym = raw_sym.strip()
            if not sym:
                continue
            orig = sym.split(" as ")[0].strip()
            assert orig in exports_map[tname], f"[{f.name}] '{orig}' not exported by {tname}"

# Acyclic DFS
visiting = set()
visited = set()
def dfs(node):
    if node in visiting:
        raise AssertionError(f"Circular ES module dependency involving {node}")
    if node in visited:
        return
    visiting.add(node)
    for nxt in deps_map[node]:
        dfs(nxt)
    visiting.remove(node)
    visited.add(node)

for mod in deps_map:
    dfs(mod)

html_ids = set(re.findall(r'\bid="([^"]+)"', html))
missing_ids = sorted(all_js_ids - html_ids)
print(f"HTML IDs: {len(html_ids)}, JS IDs: {len(all_js_ids)}, Missing: {missing_ids}")
assert not missing_ids, f"Missing HTML IDs referenced in JS: {missing_ids}"
print("ES MODULES & DELIMITERS: OK (acyclic graph verified)")

# 4. Validate Service Worker precache completeness
m_pre = re.search(r"const PRECACHE_ASSETS = \[(.*?)\];", sw, re.S)
assert m_pre, "PRECACHE_ASSETS not found in sw.js"
precache = re.findall(r'"([^"]+)"', m_pre.group(1))
for asset in precache:
    assert asset.startswith("./"), f"Non-relative SW asset: {asset}"
    if asset == "./":
        continue
    assert (ROOT / asset[2:]).exists(), f"Missing SW precache asset: {asset}"
for f in js_files:
    assert f"./js/{f.name}" in precache, f"JS module missing from sw.js precache: {f.name}"
for required in ("./index.html", "./styles.css", "./manifest.webmanifest", "./assets/icon.svg", "./assets/icon-180.png", "./assets/icon-192.png", "./assets/icon-512.png", "./assets/icon-maskable-512.png"):
    assert required in precache, f"Required asset missing from sw.js precache: {required}"

# The app is served cache first: changed files only reach users if CACHE_NAME changes too.
digest = hashlib.sha256()
for asset in precache:
    if asset != "./":
        digest.update(asset.encode() + (ROOT / asset[2:]).read_bytes().replace(b"\r\n", b"\n"))
expected_hash = digest.hexdigest()[:8]
cache_name = re.search(r'const CACHE_NAME = "([^"]+)"', sw).group(1)
assert cache_name.endswith(f"-{expected_hash}"), f"Cached files changed: end CACHE_NAME in sw.js with -{expected_hash} (currently {cache_name})"
print(f"SERVICE WORKER PRECACHE: OK ({len(precache)} assets, {cache_name})")

# 5. Validate 16 recipes in js/recipes.js
rec_js = js_texts["recipes.js"]
def extract_export_json(name):
    marker = f"export const {name} = "
    s = rec_js.index(marker) + len(marker)
    e = rec_js.index(";\n", s)
    return json.loads(rec_js[s:e])

main_batches = extract_export_json("mainBatches")
breakfasts = extract_export_json("breakfastRotations")
snacks = extract_export_json("snackRotations")
assert len(main_batches) == 4 and len(breakfasts) == 4 and len(snacks) == 4

valid_units = {"g", "ml", "pièce", "tranche", "c. à c.", "c. à s."}
all_text = "\n".join([html, css, sw, readme, *js_texts.values()])
for fish in ("cabillaud", "colin", "saumon", "truite", "cabillau"):
    assert fish not in all_text.lower(), f"Forbidden fish found: {fish}"
assert "Tomate concassée" not in rec_js
assert any(i["item"] == "Jus de citron" for i in main_batches[2]["lunch"]["ingredients"])
assert any(i["item"] == "Jus de citron" for i in main_batches[3]["dinner"]["ingredients"])

for idx, lot in enumerate(main_batches, 1):
    for slot in ("lunch", "dinner"):
        r = lot[slot]
        m = r["macros"]
        calc = m["p"] * 4 + m["l"] * 9 + m["g"] * 4
        assert abs(calc - m["kcal"]) / m["kcal"] <= 0.10, f"Macro drift Lot{idx}.{slot}: {m} calc={calc}"
        for ing in r["ingredients"]:
            assert ing["item"].strip() and ing["qty"] > 0 and ing["unit"] in valid_units
for label, r in [("Breakfast1", breakfasts[0]), ("Breakfast3", breakfasts[2]), ("Snack1", snacks[0])]:
    chia = [i for i in r["ingredients"] if i["item"] == "Graines de chia"]
    assert len(chia) == 1 and chia[0]["qty"] == 10 and chia[0]["unit"] == "g", f"Missing chia in {label}"
assert not any(i["item"] == "Graines de chia" for i in main_batches[3]["dinner"]["ingredients"])
print("RECIPES, CHIA & NO-FISH CHECK: OK")

# 6. Feature & security regression checks
app_js = js_texts["app.js"]
off_js = js_texts["off.js"]
scanner_js = js_texts["scanner.js"]
storage_js = js_texts["storage.js"]
sync_js = js_texts["sync.js"]
assert "X-User-Agent" not in off_js
assert "cdn.jsdelivr.net" not in scanner_js and "fastly.jsdelivr.net" not in scanner_js
assert "./vendor/barcode-detector/pure.js" in scanner_js
assert "setZXingModuleOverrides" in scanner_js and "zxing_reader.wasm" in scanner_js
assert "./js/vendor/barcode-detector/pure.js" in precache
assert "./js/vendor/barcode-detector/zxing_reader.wasm" in precache
assert "etapes" not in app_js.lower() or "étapes cochées" in app_js
assert '"s3", "s3"' in app_js and '"s8_bf", "s8"' in app_js and '"s8_sn", "s8"' in app_js
assert "gistToken" not in storage_js.split("buildBackupObject")[1].split("validateBackupObject")[0]
assert "PBKDF2" in sync_js and "AES-GCM" in sync_js
assert "seche_food_favorites" in storage_js
assert "hydrateFromIdbIfEmpty" in app_js and "shouldRemindBackup" in app_js
assert 'http-equiv="Content-Security-Policy"' in html
print("SECURITY & FEATURE CHECKS: OK")

# 7. Privacy & secret audit across all repo source files
pat = re.compile(r"hugo|@gmail|@hotmail|@outlook|fr-CH|fr-FR|Google Drive|Android|2027|96\.5|175 cm|199[0-9]|200[0-9]|sauvegarde_|C:\\Users|hugom|ghp_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}", re.I)
scan_paths = [ROOT / "index.html", ROOT / "styles.css", ROOT / "sw.js", ROOT / "manifest.webmanifest", ROOT / "README.md", ROOT / "assets" / "icon.svg", *js_files]
hits = []
for p in scan_paths:
    for ln, line in enumerate(read_text(p).splitlines(), 1):
        m = pat.search(line)
        if m:
            # Allow known benign public constants
            val = m.group(0)
            if p.name == "icon.svg" and "2000/svg" in line:
                continue
            if p.name == "index.html" and "3017620422003" in line:
                continue
            if p.name == "off.js" and "<= 2000" in line:
                continue
            if p.name == "sync.js" and "2000000" in line:
                continue
            if p.name == "README.md" and "Android" in line:
                continue
            hits.append((p.name, ln, val, line.strip()[:100]))
if hits:
    for h in hits:
        print("PRIVACY HIT:", h)
    raise AssertionError(f"Privacy audit failed with {len(hits)} hits")
print("PRIVACY AUDIT: OK (0 unexpected matches)")
