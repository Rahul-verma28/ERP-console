import { Check, ShieldCheck, TrendingUp } from "lucide-react"
import { AuthFrame, PanelHeadline } from "@/components/auth-frame"

// Sign in, forgot password and set password: the Console frame with a small picture of the Console.

/** A made-up glimpse of the Console: new businesses settling in and this month's payments */
function ConsolePreview() {
  const rows = [
    ["Sharma Traders", "Trial · day 3", "bg-sky-400/15 text-sky-300"],
    ["Glow Studio", "Paid · Growth", "bg-emerald-400/15 text-emerald-300"],
    ["Patel Pharma", "Call back today", "bg-amber-400/15 text-amber-300"],
  ] as const
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[440px] pb-[88px] select-none">
      <div className="mr-10 rounded-2xl border border-white/10 bg-white/[0.06] p-5 shadow-2xl shadow-black/40 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-medium tracking-wider text-indigo-200/60 uppercase">New businesses</p>
          <span className="text-[11px] text-indigo-200/50">This week</span>
        </div>
        <ul className="mt-3 grid gap-2.5">
          {rows.map(([name, state, tone]) => (
            <li key={name} className="flex items-center gap-3 text-[13px]">
              <span className="grid size-7 place-items-center rounded-lg bg-white/10 text-[11px] font-bold text-indigo-100">{name[0]}</span>
              <span className="flex-1 text-indigo-50/90">{name}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{state}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute right-0 bottom-0 w-48 rounded-2xl border border-white/10 bg-[#161c3d]/90 p-4 shadow-2xl shadow-black/50 backdrop-blur-md xl:-right-8">
        <p className="text-[11px] text-indigo-200/60">Paid this month</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-lg font-bold tabular-nums">
          ₹1,24,500 <TrendingUp className="size-3.5 text-emerald-300" />
        </p>
        <p className="mt-1 text-[11px] text-emerald-300/80">+18 businesses</p>
      </div>
    </div>
  )
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthFrame
      footer={<span className="flex items-center gap-1.5"><ShieldCheck className="size-3.5" /> Admin and Staff sign in with a two-step code</span>}
      panel={
        <>
          <PanelHeadline title="Every business on AHEAD," accent="in one place" text="Bring in businesses, set their plans and follow up until they pay. Every change reaches their ERP within seconds." />
          <ConsolePreview />
          <ul className="grid gap-2.5">
            {["Plans, orders and GST invoices", "Signups to call back, with one-click WhatsApp", "Partners and vendors see only their own"].map((p) => (
              <li key={p} className="flex items-center gap-2.5 text-sm text-indigo-50/85">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </>
      }
    >
      {children}
    </AuthFrame>
  )
}
