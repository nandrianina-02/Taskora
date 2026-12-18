import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

// --- Mots de passe ----------------------------------------------------------

// Paramètres scrypt recommandés par l'OWASP. Ils sont écrits dans l'empreinte :
// on pourra les renforcer sans invalider les mots de passe existants.
const SCRYPT = { N: 2 ** 17, r: 8, p: 1 };

function derive(password: string, salt: Buffer, options: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 32, { ...options, maxmem: 256 * options.N * options.r }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string, cost = SCRYPT): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  return `scrypt$${cost.N}$${cost.r}$${cost.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<{ valid: boolean; outdated: boolean }> {
  const [scheme, n, r, p, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return { valid: false, outdated: false };
  const expected = Buffer.from(key, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), { N: Number(n), r: Number(r), p: Number(p) });
  return { valid: actual.length === expected.length && timingSafeEqual(actual, expected), outdated: Number(n) < SCRYPT.N };
}

/** Même durée qu'une vraie vérification : l'absence d'un compte ne se mesure pas. */
export async function burnPasswordTime(password: string): Promise<void> {
  await derive(password, Buffer.alloc(16), SCRYPT);
}

// --- Jetons et empreintes ---------------------------------------------------

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");
export const sha256Hex = (value: string | Buffer): string => createHash("sha256").update(value).digest("hex");

/** Références lisibles au téléphone : ni 0/O, ni 1/I/L. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function randomCode(length: number): string {
  let code = "";
  for (let i = 0; i < length; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}
export const reference = (prefix: string): string => `${prefix}-${randomCode(4)}-${randomCode(4)}`;

// --- Chiffrement ------------------------------------------------------------

export interface Cipher {
  encrypt(plain: string): string;
  decrypt(value: string): string;
  /** Vrai si la valeur a été chiffrée avec une clé qui n'est plus la courante. */
  needsRotation(value: string): boolean;
  /** Empreinte stable et non réversible, pour comparer sans déchiffrer. */
  fingerprint(scope: string, value: string): string;
}

/** AES-256-GCM avec trousseau, pour permettre la rotation des secrets (CDC 21). */
export function createCipher(keyring: string, hashSecret: string): Cipher {
  const keys = new Map<string, Buffer>();
  let current = "";
  for (const item of keyring.split(",")) {
    const [id, encoded] = item.trim().split(":");
    if (!id || !encoded) throw new Error("ENCRYPTION_KEYS attend « identifiant:clé base64 »");
    const key = Buffer.from(encoded, "base64");
    if (key.length !== 32) throw new Error(`La clé « ${id} » doit faire 32 octets`);
    keys.set(id, key);
    current ||= id;
  }
  return {
    encrypt(plain) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", keys.get(current)!, iv);
      const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return ["v1", current, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
    },
    decrypt(value) {
      const [version, id, iv, tag, data] = value.split(".");
      const key = id ? keys.get(id) : undefined;
      if (version !== "v1" || !key || !iv || !tag || data === undefined) throw new Error("Valeur chiffrée illisible");
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
    },
    needsRotation: (value) => value.split(".")[1] !== current,
    fingerprint: (scope, value) => createHmac("sha256", hashSecret).update(`${scope}:${value}`).digest("hex").slice(0, 40),
  };
}

// --- Double authentification (TOTP, RFC 6238) -------------------------------

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return output;
}

function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of text.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function totpCode(secret: string, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = digest[19]! & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

/**
 * Accepte un décalage d'une période, pour les téléphones mal réglés. Renvoie le
 * compteur utilisé afin que l'appelant puisse refuser le rejeu d'un même code.
 */
export function verifyTotp(secret: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const counter = Math.floor(now / 30_000);
  for (const step of [0, -1, 1]) {
    if (timingSafeEqual(Buffer.from(totpCode(secret, counter + step)), Buffer.from(code))) return counter + step;
  }
  return null;
}

export const totpUri = (secret: string, email: string): string =>
  `otpauth://totp/Taskora:${encodeURIComponent(email)}?secret=${secret}&issuer=Taskora&algorithm=SHA1&digits=6&period=30`;
