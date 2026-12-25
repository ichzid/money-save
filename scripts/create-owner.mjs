import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { createOwner, hasOwner } from "../lib/auth-store.ts";
import { closeDb } from "../lib/db.ts";

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Jalankan perintah ini langsung di terminal interaktif.");
  }
  if (await hasOwner()) throw new Error("Akun pemilik sudah ada.");

  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (hidden) callback();
      else process.stdout.write(chunk, encoding, callback);
    },
  });
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  const cancelled = new AbortController();
  function cancel() {
    cancelled.abort();
  }
  terminal.on("SIGINT", cancel);
  terminal.on("close", cancel);

  async function askPassword(prompt) {
    process.stdout.write(prompt);
    hidden = true;
    try {
      return await terminal.question("", { signal: cancelled.signal });
    } finally {
      hidden = false;
      process.stdout.write("\n");
    }
  }

  try {
    const username = await terminal.question("Nama pengguna: ", { signal: cancelled.signal });
    const password = await askPassword("Kata sandi (minimal 12 karakter): ");
    const confirmation = await askPassword("Ulangi kata sandi: ");
    if (password !== confirmation) throw new Error("Kedua kata sandi tidak sama.");
    await createOwner(username, password);
    process.stdout.write("Akun pemilik berhasil dibuat. Silakan masuk.\n");
  } catch (error) {
    if (cancelled.signal.aborted) throw new Error("Penyiapan akun dibatalkan.");
    throw error;
  } finally {
    terminal.off("close", cancel);
    terminal.close();
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : "Gagal membuat akun pemilik."}\n`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
