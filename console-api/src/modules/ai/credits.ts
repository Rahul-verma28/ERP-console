import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CREDIT_INR } from '@contracts/ai';
import { prisma } from '../../kernel/db';
import { AppError } from '../../kernel/errors';
import { audit, personId } from '../../kernel/audit';
import { sendEmail } from '../../kernel/mail';
import { env } from '../../config/env';
import { getSetting } from '../system/settings';
import { findScoped, type Actor } from '../businesses/service';
import { issueLicence } from '../licences/service';
import { billToFor, pricing, sendPaymentLink } from '../billing/service';
import { creditsQuote } from '../billing/money';

// Extra AI credits for one business, on top of its plan. Paid: a credits order, paid like any
// other order (link or recorded payment); the credits arrive when it is paid. Free: Admin only,
// at once. Either way the next licence carries the new total and the ERP uses them after the
// month's plan credits. They never expire.

const DAY = 86_400_000;
/** ₹0.10 a credit, the price the credits are counted at */
export const CREDIT_PAISE = Math.round(CREDIT_INR * 100);

export const CreditsInput = z.object({
  credits: z.number().int().min(100, 'At least 100 credits').max(1_000_000, 'At most 10,00,000 credits at a time'),
  free: z.boolean().default(false),
});
export type CreditsInput = z.infer<typeof CreditsInput>;

/** A business that can take credits: open (not closed) and set up in the ERP */
async function creditable(a: Actor, businessId: string) {
  const b = await findScoped(a, businessId);
  const sub = await prisma.subscription.findUnique({ where: { businessId } });
  if (!sub || sub.status === 'closed') throw new AppError('INVALID_TRANSITION', 'This business is closed.');
  return { b, sub };
}

/** What the credits would cost, before the order is made */
export async function creditsPreview(a: Actor, businessId: string, credits: number) {
  await creditable(a, businessId);
  const [{ seller }, billTo] = await Promise.all([pricing(), billToFor(businessId)]);
  return { billTo, unitPaise: CREDIT_PAISE, ...creditsQuote(credits, CREDIT_PAISE, seller, billTo) };
}

export async function addCredits(a: Actor, businessId: string, input: CreditsInput) {
  const { sub } = await creditable(a, businessId);
  if (input.free) {
    if (a.role !== 'admin') throw new AppError('PERMISSION_DENIED', 'Only Admin can give credits free.');
    const grant = await prisma.$transaction(async (tx) => {
      const g = await tx.aiCreditGrant.create({ data: { businessId, credits: input.credits, createdById: personId(a.id) } });
      await issueLicence(tx, businessId);
      await tx.aiCreditAsk.deleteMany({ where: { businessId } });
      await audit({ actorId: personId(a.id), action: 'ai.credits.given', entity: 'business', entityId: businessId, after: { credits: input.credits } }, tx);
      return g;
    });
    return { grant, order: null };
  }
  const order = await prisma.$transaction(async (tx) => {
    const [{ seller }, billTo, payWithin] = await Promise.all([pricing(tx), billToFor(businessId, tx), getSetting<number>('orders.pay_within_days', tx)]);
    const q = creditsQuote(input.credits, CREDIT_PAISE, seller, billTo);
    // One open credits order per business: a new one replaces what was still waiting
    await tx.order.updateMany({ where: { businessId, kind: 'credits', status: { in: ['awaiting_payment', 'pending_approval'] } }, data: { status: 'cancelled', cancelReason: 'Replaced by a newer order' } });
    const o = await tx.order.create({
      data: {
        businessId, kind: 'credits', status: 'awaiting_payment', planKey: sub.planKey, cycle: sub.cycle, aiCredits: input.credits,
        lines: q.lines as unknown as Prisma.InputJsonValue, listPaise: q.listPaise, discountPaise: 0,
        taxablePaise: q.taxablePaise, cgstPaise: q.cgstPaise, sgstPaise: q.sgstPaise, igstPaise: q.igstPaise, totalPaise: q.totalPaise,
        billTo: billTo as unknown as Prisma.InputJsonValue, createdById: personId(a.id), expiresAt: new Date(Date.now() + (payWithin ?? 14) * DAY),
      },
    });
    // The partner has acted on what the client asked for
    await tx.aiCreditAsk.deleteMany({ where: { businessId } });
    await audit({ actorId: personId(a.id), action: 'order.created', entity: 'order', entityId: o.id, after: { businessId, kind: 'credits', aiCredits: input.credits, total: q.totalPaise } }, tx);
    return o;
  });
  // The link is made after the order is saved: a gateway that is down never loses the order
  await sendPaymentLink(order.id).catch((e) => console.error(`[ai] link for credits order ${order.id}:`, e instanceof Error ? e.message : e));
  return { grant: null, order: await prisma.order.findUniqueOrThrow({ where: { id: order.id } }) };
}

/** Extra credits given to each business, in total */
export async function extraByBusiness(ids: string[]) {
  const rows = await prisma.aiCreditGrant.groupBy({ by: ['businessId'], where: { businessId: { in: ids } }, _sum: { credits: true } });
  return new Map(rows.map((r) => [r.businessId, r._sum.credits ?? 0]));
}

/** Extra credits only help a business that is running: not closed, and past its first payment */
const running = (status?: string) => !!status && !['closed', 'incomplete'].includes(status);

/** What the owner sees in the ERP (Settings › AI): who bills them, the price, and what is waiting */
export async function ownerCredits(businessId: string) {
  const b = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      partner: { select: { name: true } },
      subscription: { select: { status: true } },
      aiCreditAsk: { select: { credits: true, askedBy: true, askedAt: true } },
      orders: { where: { kind: 'credits', status: 'awaiting_payment', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, aiCredits: true, totalPaise: true, expiresAt: true } },
    },
  });
  if (!b) throw new AppError('NOT_FOUND', 'Business not found.');
  const o = b.orders[0];
  return {
    billedBy: b.partner ? { kind: 'partner' as const, name: b.partner.name } : { kind: 'ahead' as const },
    open: running(b.subscription?.status),
    unitPaise: CREDIT_PAISE,
    // A partner's client never sees the partner's bill
    order: o && !b.partner ? { id: o.id, credits: o.aiCredits ?? 0, totalPaise: o.totalPaise, expiresAt: o.expiresAt } : null,
    ask: b.partner ? b.aiCreditAsk : null,
  };
}

/** The owner buys credits from the ERP: an order with a payment link, replacing one still waiting */
export async function ownerOrder(a: Actor, businessId: string, credits: number) {
  const now = await ownerCredits(businessId);
  if (now.billedBy.kind === 'partner') throw new AppError('PERMISSION_DENIED', `${now.billedBy.name} bills your business. Ask them for the credits.`);
  if (!now.open) throw new AppError('INVALID_TRANSITION', 'Credits can be added once the plan is active.');
  // The same amount again: the order that is waiting, not a second one
  const id = now.order?.credits === credits ? now.order.id : (await addCredits(a, businessId, { credits, free: false })).order!.id;
  return prisma.order.findUniqueOrThrow({ where: { id } });
}

/** Email the partner again about the same ask only after this long */
const ASK_AGAIN_MS = DAY;

/** A partner's client asks for credits: the partner gets an email and sees it on the business */
export async function askPartner(businessId: string, credits: number, by: string) {
  const b = await prisma.business.findUnique({ where: { id: businessId }, select: { name: true, partner: { select: { name: true, contactName: true, email: true } }, subscription: { select: { status: true } }, aiCreditAsk: true } });
  if (!b) throw new AppError('NOT_FOUND', 'Business not found.');
  if (!b.partner) throw new AppError('INVALID_TRANSITION', 'AHEAD bills this business directly. Buy the credits instead.');
  if (!running(b.subscription?.status)) throw new AppError('INVALID_TRANSITION', 'Credits can be added once the plan is active.');
  const before = b.aiCreditAsk;
  if (before && before.credits === credits && Date.now() - before.askedAt.getTime() < ASK_AGAIN_MS) return ownerCredits(businessId);
  await prisma.aiCreditAsk.upsert({ where: { businessId }, create: { businessId, credits, askedBy: by }, update: { credits, askedBy: by, askedAt: new Date() } });
  await audit({ action: 'ai.credits.asked', entity: 'business', entityId: businessId, after: { credits, by } });
  const n = credits.toLocaleString('en-IN');
  await sendEmail(b.partner.email, `${b.name} asked for ${n} AI credits`, `Hi ${b.partner.contactName},\n\n${by} at ${b.name} asked for ${n} extra AI credits.\n\nOpen the business and choose + Credits to add them:\n${new URL(`/businesses/${businessId}`, env.CONSOLE_WEB_URL)}\n\nAHEAD`).catch((e) => console.error(`[ai] ask email for ${businessId}:`, e instanceof Error ? e.message : e));
  return ownerCredits(businessId);
}
