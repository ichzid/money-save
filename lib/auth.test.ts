import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOwner, hasOwner, requireUser, sessionUser, signIn, signOut } from "./auth";
import { closeDb, db } from "./db";

const request = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    headers: new Headers(),
    setCookie: vi.fn((name: string, value: string, options: { maxAge: number }) => {
      if (options.maxAge === 0) values.delete(name);
      else values.set(name, value);
    }),
    redirect: vi.fn((path: string): never => {
      throw new Error(`Redirect: ${path}`);
    }),
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: request.values.get(name) }),
    set: request.setCookie,
  }),
  headers: async () => request.headers,
}));
vi.mock("next/navigation", () => ({ redirect: request.redirect }));

const testDatabaseUrl = process.env.MONEY_SAVE_TEST_DATABASE_URL;
const COOKIE = "money_save_session";
const USERNAME = "pemilik";
const PASSWORD = "kata sandi untuk uji";
let database: Awaited<ReturnType<typeof db>>;
let cleanup: (() => Promise<void>) | undefined;

beforeEach(async () => {
  if (!testDatabaseUrl) throw new Error("MONEY_SAVE_TEST_DATABASE_URL is required for PostgreSQL tests.");
  const schema = `moneysave${randomBytes(16).toString("hex")}`;
  const connectionString = new URL(testDatabaseUrl);
  connectionString.searchParams.set("options", `-c search_path=${schema}`);
  const admin = new Client({ connectionString: testDatabaseUrl });
  let created = false;
  cleanup = async () => {
    try {
      await closeDb();
    } finally {
      try {
        if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await admin.end();
      }
    }
  };
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  vi.stubEnv("MONEY_SAVE_DATABASE_URL", connectionString.toString());
  vi.stubEnv("MONEY_SAVE_DB_SCHEMA", schema);
  database = await db();
  const { rows: [path] } = await database.query<{ isolated: boolean }>(
    "SELECT current_schemas(false) = ARRAY[$1]::name[] AS isolated", [schema],
  );
  expect(path.isolated).toBe(true);

  vi.stubEnv("MONEY_SAVE_SECURE_COOKIE", "false");
  request.values.clear();
  request.headers.delete("x-forwarded-proto");
  vi.clearAllMocks();
});

afterEach(async () => {
  try {
    await cleanup?.();
  } finally {
    cleanup = undefined;
    vi.unstubAllEnvs();
  }
});

describe.skipIf(!testDatabaseUrl)("autentikasi pemilik", () => {
  it("menggunakan pool PostgreSQL tunggal dengan foreign key dan tidak menyimpan kata sandi mentah", async () => {
    expect(await db()).toBe(database);
    expect(await hasOwner()).toBe(false);
    await expect(database.query(
      "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, 1, $2)",
      ["0".repeat(64), Date.now() + 60_000],
    )).rejects.toMatchObject({ code: "23503" });
    await expect(createOwner(USERNAME, "pendek")).rejects.toThrow();
    await createOwner(USERNAME, PASSWORD);
    expect(await hasOwner()).toBe(true);
    const { rows: [owner] } = await database.query<{ password_hash: string }>("SELECT password_hash FROM users");
    expect(owner.password_hash).toMatch(/^argon2id-v1:[0-9a-f]{32}:[0-9a-f]{64}$/);
    await expect(createOwner("lain", PASSWORD)).rejects.toThrow("Akun pemilik sudah ada.");
  });

  it("menolak tanpa sesi dan kredensial keliru, lalu masuk dengan token yang di-hash dan keluar", async () => {
    await createOwner(USERNAME, PASSWORD);
    expect(await sessionUser()).toBeNull();
    await expect(requireUser()).rejects.toThrow("Redirect: /login");
    expect(await signIn(USERNAME, "kata sandi salah")).toBe(false);
    expect(await signIn("lain", PASSWORD)).toBe(false);
    expect(request.setCookie).not.toHaveBeenCalled();

    expect(await signIn(USERNAME, PASSWORD)).toBe(true);
    const token = request.values.get(COOKIE)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(request.setCookie).toHaveBeenCalledWith(COOKIE, token, {
      httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 604800,
    });
    const { rows: [session] } = await database.query<{ token_hash: string }>("SELECT token_hash FROM sessions");
    expect(session.token_hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(await requireUser()).toBe(USERNAME);

    await signOut();
    expect(request.setCookie).toHaveBeenLastCalledWith(COOKIE, "", expect.objectContaining({ maxAge: 0 }));
    request.values.set(COOKIE, token);
    expect(await sessionUser()).toBeNull();
  });

  it("mengaktifkan Secure melalui HTTPS atau konfigurasi, merotasi token, dan menolak sesi kedaluwarsa", async () => {
    await createOwner(USERNAME, PASSWORD);
    request.headers.set("x-forwarded-proto", "https");
    await signIn(USERNAME, PASSWORD);
    const originalToken = request.values.get(COOKIE)!;
    expect(request.setCookie).toHaveBeenLastCalledWith(COOKIE, originalToken, expect.objectContaining({ secure: true }));

    request.headers.delete("x-forwarded-proto");
    vi.stubEnv("MONEY_SAVE_SECURE_COOKIE", "true");
    await signIn(USERNAME, PASSWORD);
    const newToken = request.values.get(COOKIE)!;
    expect(newToken).not.toBe(originalToken);
    expect(request.setCookie).toHaveBeenLastCalledWith(COOKIE, newToken, expect.objectContaining({ secure: true }));
    request.values.set(COOKIE, originalToken);
    expect(await sessionUser()).toBeNull();
    request.values.set(COOKIE, newToken);
    await database.query("UPDATE sessions SET expires_at = $1 WHERE token_hash = $2", [
      Date.now() - 1, createHash("sha256").update(newToken).digest("hex"),
    ]);
    expect(await sessionUser()).toBeNull();
  });
});
