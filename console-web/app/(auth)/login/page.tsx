"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import QRCode from "qrcode"
import { Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck, Smartphone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field } from "@/components/form"
import { api, ApiError, errorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { AuthError, AuthTitle, bigButton } from "@/components/auth-frame"

// Sign in, one step at a time: email and password, then the two-step code — or, for Admin and Staff
// signing in the first time, setting up two-step with an authenticator app.

type Step = { kind: "password" } | { kind: "code"; mfaToken: string } | { kind: "setup"; setupToken: string; secret: string; qr: string }
type LoginAnswer = { accessToken?: string; mfaRequired?: true; mfaToken?: string; mfaSetupRequired?: true; setupToken?: string }

export default function LoginPage() {
  return (
    <React.Suspense>
      <Login />
    </React.Suspense>
  )
}

function Login() {
  const router = useRouter()
  const params = useSearchParams()
  const { status, signIn } = useAuth()
  const [step, setStep] = React.useState<Step>({ kind: "password" })
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [code, setCode] = React.useState("")
  const [show, setShow] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [fields, setFields] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState(false)
  const next = params.get("next")?.startsWith("/") ? params.get("next")! : "/"

  React.useEffect(() => {
    if (status === "authenticated") router.replace(next)
  }, [status, router, next])

  const done = async (token: string) => {
    await signIn(token)
    router.replace(next)
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setFields({})
    try {
      await fn()
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields)
      else setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const submitPassword = () =>
    run(async () => {
      const r = await api.post<LoginAnswer>("/auth/login", { email: email.trim(), password })
      if (r.accessToken) return done(r.accessToken)
      if (r.mfaRequired && r.mfaToken) return setStep({ kind: "code", mfaToken: r.mfaToken })
      if (r.mfaSetupRequired && r.setupToken) {
        const s = await api.post<{ secret: string; otpauthUrl: string }>("/auth/mfa/setup", { setupToken: r.setupToken })
        setStep({ kind: "setup", setupToken: r.setupToken, secret: s.secret, qr: await QRCode.toDataURL(s.otpauthUrl, { margin: 1, width: 360 }) })
      }
    })

  const submitCode = () =>
    run(async () => {
      if (!/^\d{6}$/.test(code)) {
        setFields({ code: "Enter the 6-digit code" })
        return
      }
      const r =
        step.kind === "code"
          ? await api.post<{ accessToken: string }>("/auth/mfa", { mfaToken: step.mfaToken, code })
          : step.kind === "setup"
            ? await api.post<{ accessToken: string }>("/auth/mfa/enable", { setupToken: step.setupToken, code })
            : null
      if (r) await done(r.accessToken)
    }).finally(() => setCode(""))

  if (step.kind === "password") {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void submitPassword() }} className="grid" noValidate>
        <AuthTitle title="Welcome back" subtitle="Sign in to the AHEAD Console with your email and password." />
        <div className="grid gap-5">
          <Field label="Email" error={fields.email}>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="pl-10" aria-invalid={!!fields.email} />
            </div>
          </Field>
          <div className="grid gap-1.5">
            <Field label="Password" error={fields.password}>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" className="pr-11 pl-10" aria-invalid={!!fields.password} />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            <Link href="/forgot" className="justify-self-end text-[13px] font-medium text-primary hover:underline">Forgot password?</Link>
          </div>
          <AuthError message={error} />
          <Button type="submit" size="lg" className={bigButton} disabled={busy || !email || !password}>{busy && <Loader2 className="animate-spin" />} {busy ? "Signing in…" : "Sign in"}</Button>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">No login yet? Ask your AHEAD admin or partner owner to invite you.</p>
        </div>
      </form>
    )
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submitCode() }} className="grid" noValidate>
      <AuthTitle
        icon={step.kind === "setup" ? <ShieldCheck /> : <Smartphone />}
        title={step.kind === "setup" ? "Set up two-step sign-in" : "Enter your code"}
        subtitle={step.kind === "setup"
          ? "Your role needs it. Scan this with Google Authenticator, Microsoft Authenticator or any authenticator app, then type the 6-digit code it shows."
          : "Open your authenticator app and type the 6-digit code for AHEAD Console."}
      />
      <div className="grid gap-5">
        {step.kind === "setup" && (
          <div className="grid justify-items-center gap-2 rounded-xl border bg-white p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={step.qr} alt="Two-step sign-in QR code" width={180} height={180} />
            <p className="text-center text-xs text-neutral-600">Can’t scan? Type this key: <span className="font-mono break-all text-neutral-900">{step.secret}</span></p>
          </div>
        )}
        <Field label="6-digit code" error={fields.code}>
          <Input inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="• • • • • •" className="text-center font-mono text-xl tracking-[0.5em]" aria-invalid={!!fields.code} />
        </Field>
        <AuthError message={error} />
        <Button type="submit" size="lg" className={bigButton} disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />} {busy ? "Checking…" : step.kind === "setup" ? "Turn on and sign in" : "Sign in"}</Button>
        <button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={() => { setStep({ kind: "password" }); setCode(""); setError(null) }}>Use a different login</button>
      </div>
    </form>
  )
}
