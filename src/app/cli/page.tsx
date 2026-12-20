"use client";

import { Suspense, useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient, type Session } from "@supabase/supabase-js";

import { AuthShell } from "@/components/auth/auth-shell";
import { GoogleButton } from "@/components/auth/google-button";
import { Turnstile, TURNSTILE_SITE_KEY } from "@/components/auth/turnstile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Signs in the `autokufe` terminal command. The session made here is separate
// from the browser's: it is never stored, only posted to the command listening
// on this computer (127.0.0.1).
function CliLogin() {
  const params = useSearchParams();
  const port = Number(params.get("port"));
  const state = params.get("state") ?? "";
  const valid = Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[0-9a-f]{32}$/.test(state);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const onCaptcha = useCallback((t: string | null) => setCaptchaToken(t), []);

  const client = () =>
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

  // A form POST keeps the tokens out of the address bar and the history.
  const handOver = (session: Session) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = `http://127.0.0.1:${port}/callback`;
    const fields = { state, access_token: session.access_token, refresh_token: session.refresh_token };
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
  };

  const handleGoogle = async (idToken: string, nonce: string) => {
    setError(null);
    const { data, error } = await client().auth.signInWithIdToken({ provider: "google", token: idToken, nonce });
    if (error || !data.session) return setError(error?.message ?? "No pudimos iniciar la sesión");
    handOver(data.session);
  };

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (TURNSTILE_SITE_KEY && !captchaToken) return setError("Completa la verificación de seguridad");
    setLoading(true);
    setError(null);
    const { data, error } = await client().auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: captchaToken ?? undefined },
    });
    setCaptchaToken(null);
    setCaptchaRound((n) => n + 1);
    setLoading(false);
    if (error || !data.session) return setError("Correo o contraseña incorrectos");
    handOver(data.session);
  };

  if (!valid) {
    return (
      <AuthShell title="Enlace incompleto" description="Ejecuta autokufe login en la terminal para abrir esta página.">
        {null}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Conectar la terminal" description="Entra para que el comando autokufe use tu cuenta en este equipo.">
      {error && (
        <div className="ak-auth-error" role="alert">{error}</div>
      )}
      <GoogleButton onCredential={handleGoogle} />
      <form onSubmit={handlePassword} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Correo electrónico</Label>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Contraseña</Label>
          <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <Turnstile key={captchaRound} onToken={onCaptcha} />
        <button type="submit" className="ak-cta w-full" disabled={loading}>
          {loading ? "Conectando..." : "Conectar"}
        </button>
      </form>
    </AuthShell>
  );
}

export default function CliPage() {
  return (
    <Suspense>
      <CliLogin />
    </Suspense>
  );
}
