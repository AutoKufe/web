"use client";

import { Suspense, useCallback, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Turnstile, TURNSTILE_SITE_KEY } from "@/components/auth/turnstile";
import { GoogleButton } from "@/components/auth/google-button";
import { AuthShell } from "@/components/auth/auth-shell";

type Step = "start" | "code" | "password";

const ERROR_MESSAGES: Record<string, string> = {
  "Invalid login credentials": "Correo o contraseña incorrectos",
  "Email not confirmed": "Debes confirmar tu correo electrónico",
  "Too many requests": "Demasiados intentos. Intenta de nuevo más tarde",
  "Token has expired or is invalid": "El código expiró o no es correcto",
  "Email rate limit exceeded": "Demasiados intentos. Intenta de nuevo más tarde",
};

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const searchParams = useSearchParams();
  // /login?clave opens the password form directly (accounts that have a password).
  const [step, setStep] = useState<Step>(searchParams.has("clave") ? "password" : "start");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  // A captcha token works once: bumping the key mounts a fresh widget.
  const [captchaRound, setCaptchaRound] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const urlErrorCode = searchParams.get("error");
  const urlError =
    urlErrorCode === "recovery_failed"
      ? "El link de recuperación expiró o ya fue usado. Pide uno nuevo."
      : urlErrorCode === "auth_failed"
        ? "No pudimos iniciar tu sesión. Intenta de nuevo."
        : null;
  const onCaptcha = useCallback((t: string | null) => setCaptchaToken(t), []);

  const renewCaptcha = () => {
    setCaptchaToken(null);
    setCaptchaRound((n) => n + 1);
  };

  const fail = (message: string) => {
    setError(ERROR_MESSAGES[message] || message);
    setLoading(false);
  };

  // Staging only lets users with the dev or super_admin role keep a session.
  const stagingAllows = async (userId: string | undefined) => {
    const hostname = window.location.hostname;
    const environment = process.env.NEXT_PUBLIC_ENVIRONMENT || "production";
    if (!(hostname.includes("dev.autokufe.com") || environment === "staging")) return true;
    if (!userId) return true;

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .is("revoked_at", null);
    const userRoles = roles?.map((r) => r.role) || [];
    if (userRoles.includes("dev") || userRoles.includes("super_admin")) return true;

    await supabase.auth.signOut();
    setError(
      "El ambiente de staging está reservado para desarrolladores. Si necesitas acceso, contacta al equipo de desarrollo.",
    );
    setLoading(false);
    return false;
  };

  const enter = (userId: string | undefined) => async () => {
    if (!(await stagingAllows(userId))) return;
    const isAdminDomain = window.location.hostname.includes("admin.");
    router.push(isAdminDomain ? "/support" : "/clientes");
    router.refresh();
  };

  const handleGoogle = async (idToken: string, nonce: string) => {
    setLoading(true);
    setError(null);
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
      nonce,
    });
    if (error) return fail(error.message);
    // Records when a new account accepted the terms shown under the button.
    if (data.user && !data.user.user_metadata?.terms_accepted_at) {
      await supabase.auth.updateUser({ data: { terms_accepted_at: new Date().toISOString() } });
    }
    await enter(data.user?.id)();
  };

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError("Completa la verificación de seguridad");
      return;
    }
    setLoading(true);
    setError(null);

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        captchaToken: captchaToken ?? undefined,
        data: { terms_accepted_at: new Date().toISOString() },
      },
    });
    renewCaptcha();
    if (error) return fail(error.message);

    setStep("code");
    setLoading(false);
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token: code.trim(),
      type: "email",
    });
    if (error) return fail(error.message);
    await enter(data.user?.id)();
  };

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError("Completa la verificación de seguridad");
      return;
    }
    setLoading(true);
    setError(null);

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: captchaToken ?? undefined },
    });
    renewCaptcha();
    if (error) return fail(error.message);
    await enter(data.user?.id)();
  };

  const shownError = error ?? urlError;
  const errorBox = shownError && (
    <div className="ak-auth-error" role="alert">{shownError}</div>
  );

  if (step === "code") {
    return (
      <AuthShell title="Revisa tu correo" description={`Enviamos un código de 6 dígitos a ${email}`}>
        <form onSubmit={handleVerifyCode}>
          <div className="space-y-4">
            {errorBox}
            <div className="space-y-2">
              <Label htmlFor="code">Código</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                autoFocus
              />
            </div>
          </div>
          <div className="ak-auth-foot">
            <button type="submit" className="ak-cta w-full" disabled={loading}>
              {loading ? "Verificando..." : "Entrar"}
            </button>
            <button
              type="button"
              className="ak-auth-link"
              onClick={() => {
                setStep("start");
                setCode("");
                setError(null);
              }}
            >
              Usar otro correo
            </button>
          </div>
        </form>
      </AuthShell>
    );
  }

  if (step === "password") {
    return (
      <AuthShell title="Entra con tu contraseña" description="Para cuentas creadas con contraseña.">
        <form onSubmit={handlePassword}>
          <div className="space-y-4">
            {errorBox}
            <div className="space-y-2">
              <Label htmlFor="email">Correo electrónico</Label>
              <Input
                id="email"
                type="email"
                placeholder="correo@ejemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Contraseña</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Turnstile key={captchaRound} onToken={onCaptcha} />
          </div>
          <div className="ak-auth-foot">
            <button type="submit" className="ak-cta w-full" disabled={loading}>
              {loading ? "Ingresando..." : "Ingresar"}
            </button>
            <button
              type="button"
              className="ak-auth-link"
              onClick={() => {
                setStep("start");
                setError(null);
              }}
            >
              Volver
            </button>
          </div>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Entra o crea tu cuenta" description="Con Google o con un código que llega a tu correo.">
      <div className="space-y-4">
        {errorBox}
        <GoogleButton onCredential={handleGoogle} />
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          o con tu correo
          <div className="h-px flex-1 bg-border" />
        </div>
        <form onSubmit={handleSendCode} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Correo electrónico</Label>
            <Input
              id="email"
              type="email"
              placeholder="correo@ejemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <Turnstile key={captchaRound} onToken={onCaptcha} />
          <button type="submit" className="ak-cta w-full" disabled={loading}>
            {loading ? "Enviando..." : "Enviarme un código"}
          </button>
        </form>
      </div>
      <div className="ak-auth-foot">
        <p className="ak-auth-legal">
          Al continuar aceptas los{" "}
          <Link href="/terminos" target="_blank" className="underline">
            términos
          </Link>
          , la{" "}
          <Link href="/privacidad" target="_blank" className="underline">
            política de privacidad
          </Link>{" "}
          y el{" "}
          <Link href="/tratamiento-datos" target="_blank" className="underline">
            tratamiento de datos personales
          </Link>
          , y declaras estar autorizado para procesar la información de tus clientes.
        </p>
      </div>
    </AuthShell>
  );
}
