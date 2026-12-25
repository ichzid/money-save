import { redirect } from "next/navigation";
import { sessionUser } from "../../lib/auth";
import { loginAction } from "../actions";
import { ActionForm } from "../forms";

export default async function LoginPage() {
  if (await sessionUser()) redirect("/");

  return (
    <main className="login-shell">
      <div className="login-card panel">
        <header className="login-intro">
          <div className="brand"><span className="brand-mark" aria-hidden="true" /> Money Save</div>
        </header>
        <section className="login-content" aria-labelledby="login-title">
          <h1 id="login-title">Masuk ke akun</h1>
          <p className="muted">Masukkan nama pengguna dan kata sandi untuk melanjutkan.</p>
          <ActionForm action={loginAction} className="login-form" submit="Masuk">
            <label>Nama pengguna<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required /></label>
            <label>Kata sandi<input name="password" type="password" autoComplete="current-password" required /></label>
          </ActionForm>
        </section>
      </div>
    </main>
  );
}
