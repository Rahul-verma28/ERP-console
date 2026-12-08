"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, KeyRound, Loader2, Mail, MailCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field } from "@/components/form"
import { AuthError, AuthTitle, bigButton } from "@/components/auth-frame"
import { api, errorMessage } from "@/lib/api"

const backLink = "inline-flex items-center justify-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"

export default function ForgotPage() {
  const [email, setEmail] = React.useState("")
  const [tried, setTried] = React.useState(false)
  const [sent, setSent] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const problem = !email.trim() ? "Enter your email" : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "Enter a valid email, like you@company.com" : null

  const send = async () => {
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      await api.post("/auth/forgot", { email: email.trim() })
      setSent(true)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className="grid">
        <AuthTitle tone="success" icon={<MailCheck />} title="Check your email" subtitle={<>If <b className="text-foreground">{email.trim()}</b> has a Console login, a link to choose a new password is on its way. It works once, for 24 hours.</>} />
        <div className="grid gap-4">
          <p className="rounded-xl border bg-card px-3.5 py-3 text-[13px] leading-relaxed text-muted-foreground">Nothing in a few minutes? Look in Spam, or ask your AHEAD admin or partner owner to send you a new login link.</p>
          <AuthError message={error} />
          <Button type="button" variant="outline" size="lg" className="h-11 w-full" disabled={busy} onClick={() => void send()}>
            {busy && <Loader2 className="animate-spin" />} Send the link again
          </Button>
          <Link href="/login" className={backLink}><ArrowLeft className="size-3.5" /> Back to sign in</Link>
        </div>
      </div>
    )
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void send() }} className="grid" noValidate>
      <AuthTitle icon={<KeyRound />} title="Forgot your password?" subtitle="Type the email you sign in with. We’ll send you a link to choose a new one." />
      <div className="grid gap-5">
        <Field label="Email" error={tried ? problem : null}>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className="pl-10" aria-invalid={tried && !!problem} />
          </div>
        </Field>
        <AuthError message={error} />
        <Button type="submit" size="lg" className={bigButton} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {busy ? "Sending…" : "Send link"}</Button>
        <Link href="/login" className={backLink}><ArrowLeft className="size-3.5" /> Back to sign in</Link>
      </div>
    </form>
  )
}
