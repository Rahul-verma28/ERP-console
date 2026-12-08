import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../kernel/db';
import { AppError } from '../../kernel/errors';
import { audit } from '../../kernel/audit';
import { validate } from '../../middleware/request';
import { allow, requireStaff } from '../../middleware/auth';

// Unfinished signups: people who verified their mobile on the ERP's signup page and stopped
// before the workspace was made. Sales calls them; Admin, Staff and Sales see all of them, a
// vendor only the ones who came by their referral link. A lead leaves this list on its own once
// the same mobile signs up.

const router = Router();
router.use(requireStaff);

/** What a person may see: everyone for the AHEAD team, a vendor their own referrals */
async function scope(staff: { id: string; role: string }): Promise<Prisma.SignupLeadWhereInput> {
  if (staff.role !== 'vendor') return {};
  const me = await prisma.consoleUser.findUnique({ where: { id: staff.id }, select: { referralCode: true } });
  return { referralCode: me?.referralCode ?? '__none__' };
}

/** Every lead this person may see, newest step first; the page sorts them into open, contacted, closed and finished */
router.get('/', allow('admin', 'staff', 'sales', 'vendor'), async (req, res) => {
  const rows = await prisma.signupLead.findMany({ where: await scope(req.staff!), orderBy: { updatedAt: 'desc' }, take: 1000 });
  const people = await prisma.consoleUser.findMany({ where: { id: { in: rows.map((r) => r.contactedById).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  res.json({ data: rows.map((r) => ({ ...r, contactedBy: people.find((p) => p.id === r.contactedById)?.name ?? null })) });
});

const Patch = z.object({
  status: z.enum(['new', 'contacted', 'closed']).optional(),
  note: z.string().trim().max(500).nullish(),
});

router.patch('/:id', allow('admin', 'staff', 'sales', 'vendor'), validate(z.object({ id: z.string().uuid() }), 'params'), validate(Patch), async (req, res) => {
  const id = String(req.params.id);
  const body = req.body as z.infer<typeof Patch>;
  const lead = await prisma.signupLead.findFirst({ where: { id, ...(await scope(req.staff!)) } });
  if (!lead) throw new AppError('NOT_FOUND', 'Signup not found.');
  if (lead.completedAt) throw new AppError('CONFLICT', 'This person has already made their business.');
  const updated = await prisma.signupLead.update({
    where: { id },
    data: {
      ...(body.note !== undefined && { note: body.note || null }),
      ...(body.status && { status: body.status }),
      ...(body.status === 'contacted' && lead.status !== 'contacted' && { contactedAt: new Date(), contactedById: req.staff!.id }),
      ...(body.status === 'new' && { contactedAt: null, contactedById: null }),
    },
  });
  if (body.status && body.status !== lead.status) await audit({ actorId: req.staff!.id, action: `signup_lead.${body.status}`, entity: 'signup_lead', entityId: id, before: { status: lead.status }, after: { status: body.status } });
  res.json(updated);
});

export default router;
