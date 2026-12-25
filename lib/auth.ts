import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { closeSession, lookupSession, openSession, SESSION_TTL_SECONDS } from "./auth-store";

export { createOwner, hasOwner } from "./auth-store";

const SESSION_COOKIE = "money_save_session";

async function cookieOptions(maxAge: number) {
  const protocol = (await headers()).get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.MONEY_SAVE_SECURE_COOKIE === "true" || protocol === "https",
    path: "/",
    maxAge,
  };
}

export async function sessionUser(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? lookupSession(token) : null;
}

export async function requireUser(): Promise<string> {
  const user = await sessionUser();
  if (user === null) redirect("/login");
  return user;
}

export async function signIn(username: string, password: string): Promise<boolean> {
  const jar = await cookies();
  const options = await cookieOptions(SESSION_TTL_SECONDS);
  const token = await openSession(username, password);
  if (token === null) return false;

  const previousToken = jar.get(SESSION_COOKIE)?.value;
  jar.set(SESSION_COOKIE, token, options);
  if (previousToken) await closeSession(previousToken);
  return true;
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await closeSession(token);
  jar.set(SESSION_COOKIE, "", await cookieOptions(0));
}
