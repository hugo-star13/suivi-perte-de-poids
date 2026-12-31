export function createBarcodeScannerController({
  modalEl,
  videoEl,
  statusEl,
  closeBtnEl,
  triggerBtnEl,
  onDetected,
  onUnsupported,
  onNotify,
  onVisibilityChange,
}) {
  let scannerStream = null;
  let scannerRafId = null;
  let scannerSessionId = 0;
  let scannerDetectorPromise = null;
  let lastFocusedBeforeScanner = null;

  async function getBarcodeDetectorInstance() {
    const wanted = ["ean_13", "ean_8", "upc_a", "upc_e"];
    if ("BarcodeDetector" in window) {
      try {
        if (typeof window.BarcodeDetector.getSupportedFormats === "function") {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          if (Array.isArray(supported) && supported.includes("ean_13")) {
            const fmts = wanted.filter((f) => supported.includes(f));
            return new window.BarcodeDetector({ formats: fmts.length ? fmts : wanted });
          }
        } else {
          return new window.BarcodeDetector({ formats: wanted });
        }
      } catch (_) {}
    }
    if (!scannerDetectorPromise) {
      scannerDetectorPromise = import("./vendor/barcode-detector/pure.js")
        .then(async (mod) => {
          if (typeof mod.setZXingModuleOverrides === "function") {
            const localWasmUrl = new URL("./vendor/barcode-detector/zxing_reader.wasm", import.meta.url).href;
            mod.setZXingModuleOverrides({
              locateFile: (path, prefix) => (path.endsWith(".wasm") ? localWasmUrl : prefix + path),
            });
          }
          const detector = new mod.BarcodeDetector({ formats: wanted });
          if (typeof detector.addEventListener === "function") {
            await new Promise((resolve, reject) => {
              detector.addEventListener("load", () => resolve(), { once: true });
              detector.addEventListener("error", (ev) => reject(ev?.detail || new Error("WASM init failed")), {
                once: true,
              });
            });
          }
          return detector;
        })
        .catch((err) => {
          scannerDetectorPromise = null;
          throw err;
        });
    }
    return scannerDetectorPromise;
  }

  function releaseStream() {
    if (scannerStream) {
      try {
        scannerStream.getTracks().forEach((t) => {
          t.stop();
        });
      } catch (_) {}
      scannerStream = null;
    }
    if (videoEl) {
      try {
        videoEl.pause();
      } catch (_) {}
      videoEl.srcObject = null;
    }
  }

  function stop(restoreFocus = false) {
    scannerSessionId++;
    if (scannerRafId !== null) {
      cancelAnimationFrame(scannerRafId);
      scannerRafId = null;
    }
    releaseStream();
    if (modalEl && !modalEl.classList.contains("hidden")) {
      const focusInside = modalEl.contains(document.activeElement);
      modalEl.classList.add("hidden");
      if (typeof onVisibilityChange === "function") onVisibilityChange(false);
      if (restoreFocus && focusInside) {
        const target =
          lastFocusedBeforeScanner && document.contains(lastFocusedBeforeScanner)
            ? lastFocusedBeforeScanner
            : triggerBtnEl;
        if (target && typeof target.focus === "function") target.focus();
      }
    }
    lastFocusedBeforeScanner = null;
  }

  async function open() {
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      if (typeof onNotify === "function") onNotify("Caméra indisponible (HTTPS requis)");
      if (typeof onUnsupported === "function") {
        onUnsupported(
          "Scanner caméra indisponible sur ce navigateur (HTTPS requis). Saisissez le code-barres manuellement.",
        );
      }
      return;
    }
    stop(false);
    const mySession = scannerSessionId;
    lastFocusedBeforeScanner = document.activeElement instanceof HTMLElement ? document.activeElement : triggerBtnEl;
    modalEl.classList.remove("hidden");
    if (typeof onVisibilityChange === "function") onVisibilityChange(true);
    statusEl.textContent = "Ouverture de la caméra…";
    if (closeBtnEl) closeBtnEl.focus();

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
    } catch (_) {
      if (mySession !== scannerSessionId) return;
      statusEl.textContent = "Accès à la caméra refusé ou indisponible. Saisissez le code-barres manuellement.";
      return;
    }
    if (mySession !== scannerSessionId) {
      try {
        stream.getTracks().forEach((t) => {
          t.stop();
        });
      } catch (_) {}
      return;
    }
    scannerStream = stream;
    videoEl.srcObject = stream;
    try {
      await videoEl.play();
    } catch (_) {}
    if (mySession !== scannerSessionId) return;

    statusEl.textContent = "Chargement du lecteur de code-barres…";
    let detector = null;
    try {
      detector = await getBarcodeDetectorInstance();
    } catch (_) {
      if (mySession !== scannerSessionId) return;
      releaseStream();
      statusEl.textContent =
        "Lecteur de code-barres indisponible (hors ligne ou bloqué). Saisissez le code EAN manuellement.";
      return;
    }
    if (mySession !== scannerSessionId) return;

    statusEl.textContent = "Placez le code-barres dans le cadre.";
    let lastScanTs = 0;
    let detectBusy = false;

    const tick = (ts) => {
      if (mySession !== scannerSessionId) return;
      if (!detectBusy && ts - lastScanTs >= 150 && videoEl.readyState >= 2) {
        lastScanTs = ts;
        detectBusy = true;
        detector
          .detect(videoEl)
          .then((codes) => {
            detectBusy = false;
            if (mySession !== scannerSessionId) return;
            const found = Array.isArray(codes)
              ? codes.find((c) => c && /^\d{8,14}$/.test(String(c.rawValue || "").trim()))
              : null;
            if (found) {
              const code = String(found.rawValue).trim();
              if (typeof navigator.vibrate === "function") {
                try {
                  navigator.vibrate(40);
                } catch (_) {}
              }
              stop(false);
              if (typeof onDetected === "function") onDetected(code);
            }
          })
          .catch(() => {
            detectBusy = false;
          });
      }
      scannerRafId = requestAnimationFrame(tick);
    };
    scannerRafId = requestAnimationFrame(tick);
  }

  function isOpen() {
    return Boolean(modalEl && !modalEl.classList.contains("hidden"));
  }

  return { open, stop, isOpen };
}
