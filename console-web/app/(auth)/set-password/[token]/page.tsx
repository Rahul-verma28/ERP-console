"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, Eye, EyeOff, KeyRound, Link2Off, Loader2, Lock, PartyPopper } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field } from "@/components/form"
import { AuthError, AuthTitle, bigButton } from "@/components/auth-frame"
import { api, ApiError, errorMessage } from "@/lib/api"
import { useApi } from "@/lib/use-api"
import { cn } from "@/lib/utils"

// An invite (new Console account: team, vendor or partner) or a reset link: choose a password,
// then sign in. The rules match console-api: 10+ characters, letters and a number, not the email name.

const checks = (pw: string, email: string) => {
  const name = email.split("@")[0].toLowerCase()
  return [
    { label: "10 or more characters", ok: pw.length >= 10 },
    { label: "A letter and a number", ok: /[a-z]/i.test(pw) && /\d/.test(pw) },
    { label: "Not your email name", ok: !!pw && !(name.length >= 3 && pw.toLowerCase().includes(name)) },
  ]
}
const problem = (pw: string, email: string) =>
  !pw ? "Choose a password" : pw.length < 10 ? "Use at least 10 characters" : !/[a-z]/i.test(pw) || !/\d/.test(pw) ? "Use letters and at least one number" : pw.toLowerCase().includes(email.split("@")[0].toLowerCase()) ? "Don’t use your email name in the password" : null

function PasswordBox({ value, onChange, placeholder, autoFocus, invalid }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean; invalid?: boolean }) {
  const [shown, setShown] = React.useState(false)
  return (
    <div className="relative">
      <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type={shown ? "text" : "password"} autoComplete="new-password" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pr-11 pl-10" aria-invalid={invalid} spellCheck={false} />
      <button type="button" onClick={() => setShown((v) => !v)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground hover:text-foreground" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}>
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

export default function SetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = React.use(params)
  const router = useRouter()
  const link = useApi<{ name: string; email: string; purpose: "invite" | "reset" }>(`/auth/link/${token}`)
  const [pw, setPw] = React.useState("")
  const [again, setAgain] = React.useState("")
  const [tried, setTried] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [done, setDone] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  if (link.error) {
    return (
      <div className="grid">
        <AuthTitle tone="danger" icon={<Link2Off />} title="This link doesn’t work" subtitle={link.error.message} />
        <div className="grid gap-4">
          <Link href="/forgot" className={buttonVariants({ size: "lg", className: bigButton })}>Get a new link</Link>
          <p className="text-center text-[13px] leading-relaxed text-muted-foreground">New here? Ask the person who invited you to send the invite again.</p>
        </div>
      </div>
    )
  }
  if (!link.data) return <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" aria-label="Opening your link" />

  const { name, email, purpose } = link.data
  if (done) {
    return (
      <div className="grid">
        <AuthTitle tone="success" icon={<PartyPopper />} title={purpose === "invite" ? "You’re all set" : "Password changed"} subtitle={<>Sign in with <b className="text-foreground">{email}</b> and your new password.</>} />
        <Button size="lg" className={bigButton} onClick={() => router.replace("/login")}>Sign in</Button>
      </div>
    )
  }

  const p = problem(pw, email)
  const mismatch = !again ? "Type the password again" : again !== pw ? "Passwords don’t match" : null
  // Shown while typing only once the second box is as long as the first
  const againError = again ? (again !== pw && (tried || again.length >= pw.length) ? "Passwords don’t match" : null) : tried ? mismatch : null
  const save = async () => {
    setTried(true)
    if (p || mismatch) return
    setBusy(true)
    setError(null)
    try {
      await api.post(`/auth/link/${token}`, { password: pw })
      setDone(true)
    } catch (e) {
      setError(e instanceof ApiError && e.fields.password ? e.fields.password : errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const list = checks(pw, email)
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save() }} className="grid" noValidate>
      <AuthTitle
        icon={<KeyRound />}
        title={purpose === "invite" ? `Welcome, ${name.split(" ")[0]}` : "Choose a new password"}
        subtitle={purpose === "invite" ? <>Choose a password for your AHEAD Console login, <b className="text-foreground">{email}</b>. Only you will know it.</> : <>For <b className="text-foreground">{email}</b>. Your old password stops working.</>}
      />
      <div className="grid gap-5">
        <div className="grid gap-3">
          <Field label="New password" error={tried ? p : null}>
            <PasswordBox value={pw} onChange={setPw} placeholder="At least 10 characters" autoFocus invalid={tried && !!p} />
          </Field>
          <ul className="grid gap-1.5" aria-live="polite">
            {list.map((c) => (
              <li key={c.label} className={cn("flex items-center gap-2 text-xs transition-colors", c.ok ? "text-emerald-600" : "text-muted-foreground")}>
                <span className={cn("grid size-4 place-items-center rounded-full", c.ok ? "bg-emerald-500/15" : "bg-muted")}>{c.ok && <Check className="size-2.5" strokeWidth={3.5} />}</span>
                {c.label}
              </li>
            ))}
          </ul>
        </div>
        <Field label="Type it again" error={againError}>
          <PasswordBox value={again} onChange={setAgain} placeholder="Same password" invalid={!!againError} />
        </Field>
        <AuthError message={error} />
        <Button type="submit" size="lg" className={bigButton} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {busy ? "Saving…" : purpose === "invite" ? "Save and continue" : "Save password"}</Button>
      </div>
    </form>
  )
}
