import { MAX_BACKUP_BYTES, getUtf8ByteLength } from "./storage.js";

const GIST_FILENAME = "suivi_poids_encrypted.json";
const DEFAULT_ITERATIONS = 150000;

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getCrypto() {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error("Chiffrement Web Crypto indisponible dans ce contexte (HTTPS requis).");
  }
  return globalThis.crypto;
}

async function deriveAesKey(passphrase, salt, iterations, usages) {
  const cryptoApi = getCrypto();
  const enc = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return cryptoApi.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

export async function encryptBackupPayload(backupObj, passphrase) {
  const pass = String(passphrase || "");
  if (pass.length < 8) {
    throw new Error("Le mot de passe de chiffrement doit contenir au moins 8 caractères.");
  }
  const cryptoApi = getCrypto();
  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(pass, salt, DEFAULT_ITERATIONS, ["encrypt"]);
  const plainBytes = new TextEncoder().encode(JSON.stringify(backupObj));
  const cipherBuf = await cryptoApi.subtle.encrypt({ name: "AES-GCM", iv }, key, plainBytes);
  return {
    app: "plan-alimentaire-seche-encrypted",
    v: 1,
    alg: "AES-GCM-256",
    kdf: "PBKDF2-SHA256",
    iterations: DEFAULT_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf))
  };
}

export async function decryptBackupPayload(encryptedObj, passphrase) {
  const pass = String(passphrase || "");
  if (!pass) throw new Error("Saisissez le mot de passe de chiffrement.");
  if (!encryptedObj || typeof encryptedObj !== "object" || encryptedObj.app !== "plan-alimentaire-seche-encrypted") {
    throw new Error("Enveloppe chiffrée invalide.");
  }
  const iterations = Number(encryptedObj.iterations);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 2000000) {
    throw new Error("Paramètres de dérivation de clé invalides.");
  }
  let salt, iv, ciphertext;
  try {
    salt = base64ToBytes(encryptedObj.salt);
    iv = base64ToBytes(encryptedObj.iv);
    ciphertext = base64ToBytes(encryptedObj.ciphertext);
  } catch (_) {
    throw new Error("Données chiffrées corrompues.");
  }
  if (salt.length < 8 || iv.length !== 12 || ciphertext.length < 16) {
    throw new Error("Données chiffrées incomplètes.");
  }
  const cryptoApi = getCrypto();
  const key = await deriveAesKey(pass, salt, iterations, ["decrypt"]);
  let plainBuf;
  try {
    plainBuf = await cryptoApi.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  } catch (_) {
    throw new Error("Mot de passe incorrect ou sauvegarde chiffrée corrompue.");
  }
  if (plainBuf.byteLength > MAX_BACKUP_BYTES) {
    throw new Error("Sauvegarde chiffrée trop volumineuse (max 2 Mo).");
  }
  try {
    const jsonText = new TextDecoder().decode(plainBuf);
    return JSON.parse(jsonText);
  } catch (_) {
    throw new Error("Mot de passe incorrect ou sauvegarde chiffrée corrompue.");
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("Délai dépassé lors de la connexion à GitHub.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function pushEncryptedGist({ token, gistId, passphrase, backupObj }) {
  const cleanToken = String(token || "").trim();
  const cleanGistId = String(gistId || "").trim();
  if (!cleanToken) throw new Error("Token GitHub (scope gist) requis.");
  if (cleanGistId && !/^[a-fA-F0-9]{16,64}$/.test(cleanGistId)) {
    throw new Error("Identifiant Gist invalide.");
  }
  const envelope = await encryptBackupPayload(backupObj, passphrase);
  const url = cleanGistId
    ? `https://api.github.com/gists/${encodeURIComponent(cleanGistId)}`
    : "https://api.github.com/gists";
  const method = cleanGistId ? "PATCH" : "POST";
  const body = {
    description: "Sauvegarde chiffrée (Suivi Perte de Poids)",
    public: false,
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify(envelope, null, 2)
      }
    }
  };
  const res = await fetchWithTimeout(url, {
    method,
    headers: {
      "Authorization": `Bearer ${cleanToken}`,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error("Token GitHub refusé (vérifiez le scope 'gist').");
    }
    if (res.status === 404) {
      throw new Error("Gist introuvable (vérifiez l'ID Gist).");
    }
    throw new Error(`Échec de synchronisation GitHub (HTTP ${res.status}).`);
  }
  const data = await res.json();
  return { gistId: String(data.id || cleanGistId), updatedAt: String(data.updated_at || new Date().toISOString()) };
}

export async function pullEncryptedGist({ token, gistId, passphrase }) {
  const cleanToken = String(token || "").trim();
  const cleanGistId = String(gistId || "").trim();
  if (!cleanToken) throw new Error("Token GitHub (scope gist) requis.");
  if (!cleanGistId || !/^[a-fA-F0-9]{16,64}$/.test(cleanGistId)) {
    throw new Error("Identifiant Gist valide requis.");
  }
  const res = await fetchWithTimeout(`https://api.github.com/gists/${encodeURIComponent(cleanGistId)}`, {
    headers: {
      "Authorization": `Bearer ${cleanToken}`,
      "Accept": "application/vnd.github+json"
    }
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error("Token GitHub refusé (vérifiez le scope 'gist').");
    }
    if (res.status === 404) {
      throw new Error("Gist introuvable (vérifiez l'ID Gist).");
    }
    throw new Error(`Échec de récupération GitHub (HTTP ${res.status}).`);
  }
  const data = await res.json();
  const file = data && data.files ? data.files[GIST_FILENAME] : null;
  if (!file) throw new Error(`Fichier ${GIST_FILENAME} absent du Gist.`);
  let contentText = file.content;
  if (file.truncated && file.raw_url) {
    const rawRes = await fetchWithTimeout(file.raw_url);
    if (!rawRes.ok) throw new Error("Impossible de télécharger le contenu complet du Gist.");
    contentText = await rawRes.text();
  }
  if (getUtf8ByteLength(contentText) > Math.ceil(MAX_BACKUP_BYTES * 1.5)) {
    throw new Error("Sauvegarde Gist trop volumineuse (max 2 Mo).");
  }
  let envelope;
  try {
    envelope = JSON.parse(contentText);
  } catch (_) {
    throw new Error("Contenu JSON du Gist invalide.");
  }
  return decryptBackupPayload(envelope, passphrase);
}
