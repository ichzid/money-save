import { argon2Sync, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "./db.ts";

const MAX_PASSWORD_BYTES = 1024;
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

function derivePassword(password: string, salt: Buffer): Buffer {
  return argon2Sync("argon2id", {
    message: Buffer.from(password, "utf8"),
    nonce: salt,
    parallelism: 1,
    tagLength: 32,
    memory: 64 * 1024,
    passes: 3,
  });
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function hasOwner(): Promise<boolean> {
  const database = await db();
  const { rowCount } = await database.query("SELECT 1 FROM users WHERE id = 1");
  return rowCount === 1;
}

export async function createOwner(username: string, password: string): Promise<void> {
  const name = username.trim();
  if (!name || name.length > 128) {
    throw new Error("Nama pengguna harus berisi 1–128 karakter.");
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES || [...password].length < 12) {
    throw new Error("Kata sandi harus berisi minimal 12 karakter dan maksimal 1.024 byte.");
  }

  const salt = randomBytes(16);
  const hash = derivePassword(password, salt);
  const stored = `argon2id-v1:${salt.toString("hex")}:${hash.toString("hex")}`;
  const database = await db();
  const { rowCount } = await database.query(
    "INSERT INTO users (id, username, password_hash) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING",
    [name, stored],
  );
  if (rowCount === 0) throw new Error("Akun pemilik sudah ada.");
}

async function verifyOwner(username: string, password: string) {
  const name = username.trim();
  if (!name || name.length > 128 || Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return null;
  }

  const database = await db();
  const { rows: [owner] } = await database.query<{ username: string; password_hash: string }>(
    "SELECT username, password_hash FROM users WHERE id = 1",
  );
  if (!owner) return null;

  const encoded = /^argon2id-v1:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(String(owner.password_hash));
  if (!encoded) return null;
  const actual = derivePassword(password, Buffer.from(encoded[1], "hex"));
  const matches = timingSafeEqual(actual, Buffer.from(encoded[2], "hex"));
  return matches && owner.username === name ? owner : null;
}

export async function updateUsername(current: string, password: string, name: string): Promise<boolean> {
  const owner = await verifyOwner(current, password);
  if (!owner) return false;
  const database = await db();
  const { rowCount } = await database.query(
    "UPDATE users SET username = $1 WHERE id = 1 AND username = $2 AND password_hash = $3",
    [name, current, owner.password_hash],
  );
  return rowCount === 1;
}

export async function openSession(username: string, password: string): Promise<string | null> {
  if (!(await verifyOwner(username, password))) return null;
  const database = await db();
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  await database.query("DELETE FROM sessions WHERE expires_at <= $1", [now]);
  await database.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, 1, $2)",
    [hashToken(token), now + SESSION_TTL_SECONDS * 1000],
  );
  return token;
}

export async function lookupSession(token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;

  const database = await db();
  const { rows: [row] } = await database.query<{ username: string }>(`
    SELECT users.username FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = $1 AND sessions.expires_at > $2
  `, [hashToken(token), Date.now()]);
  return typeof row?.username === "string" ? row.username : null;
}

export async function closeSession(token: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
  const database = await db();
  await database.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}
