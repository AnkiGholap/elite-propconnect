import { db } from "@/server/db";

// Synthetic CRM activity for local/preview. Idempotent: skipped when demo leads already exist.

const PEOPLE: { name: string; phone: string; email: string | null; project: string; status: "NEW" | "CONTACTED" | "QUALIFIED" | "SITE_VISIT" | "NEGOTIATION" | "BOOKED" | "LOST"; source: "WEBSITE" | "PARTNER" | "REFERRAL_LINK" | "META_LEAD_FORM"; partner: boolean; note: string }[] = [
  { name: "Aditi Deshmukh", phone: "9820011001", email: "aditi.d@example.com", project: "halcyon-marine-residences", status: "NEGOTIATION", source: "PARTNER", partner: true, note: "Looking for a 3 BHK sea-view; budget 7 Cr; works in Lower Parel." },
  { name: "Rahul Bhatia", phone: "9820011002", email: null, project: "halcyon-marine-residences", status: "SITE_VISIT", source: "PARTNER", partner: true, note: "NRI buyer, visiting Mumbai next week." },
  { name: "Meera Pillai", phone: "9820011003", email: "meera.p@example.com", project: "aurelia-park-towers", status: "BOOKED", source: "PARTNER", partner: true, note: "Booked 3 BHK on a high floor." },
  { name: "Sanjay Gupta", phone: "9820011004", email: null, project: "aurelia-park-towers", status: "QUALIFIED", source: "WEBSITE", partner: false, note: "Upgrading from a 2 BHK; wants possession by 2028." },
  { name: "Farah Khan", phone: "9820011005", email: "farah.k@example.com", project: "kestrel-greens", status: "CONTACTED", source: "REFERRAL_LINK", partner: true, note: "First-time buyer; home-loan pre-approved." },
  { name: "Nikhil Joshi", phone: "9820011006", email: null, project: "kestrel-greens", status: "NEW", source: "WEBSITE", partner: false, note: "Enquired through the website form." },
  { name: "Lakshmi Narayanan", phone: "9820011007", email: "lakshmi.n@example.com", project: "meridian-orchard-heights", status: "SITE_VISIT", source: "META_LEAD_FORM", partner: false, note: "Campaign lead; prefers weekend visits." },
  { name: "Karan Malhotra", phone: "9820011008", email: null, project: "meridian-orchard-heights", status: "LOST", source: "PARTNER", partner: true, note: "Bought elsewhere." },
  { name: "Divya Rao", phone: "9820011009", email: "divya.r@example.com", project: "northgate-residency", status: "NEGOTIATION", source: "WEBSITE", partner: false, note: "Ready-to-move 3 BHK; negotiating parking." },
  { name: "Imran Sheikh", phone: "9820011010", email: null, project: "northgate-residency", status: "NEW", source: "WEBSITE", partner: false, note: "Called the sales line." },
  { name: "Pooja Sawant", phone: "9820011011", email: "pooja.s@example.com", project: "halcyon-marine-residences", status: "CONTACTED", source: "PARTNER", partner: true, note: "Interested in a 4 BHK; family decision pending." },
  { name: "Tarun Chopra", phone: "9820011012", email: null, project: "aurelia-park-towers", status: "QUALIFIED", source: "REFERRAL_LINK", partner: true, note: "Investor; wants rental-yield details." },
];

const normalise = (phone: string) => `91${phone}`;
const daysFromNow = (d: number, hour = 11) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() + d);
  t.setUTCHours(hour, 0, 0, 0);
  return t;
};

export async function seedCrm(users: Map<string, string>) {
  if ((await db.lead.count({ where: { notes: { startsWith: "[demo]" } } })) > 0) return 0;

  const partner = await db.partnerProfile.findFirst({ where: { referralCode: "DEMO-PARTNER" } });
  const projects = new Map((await db.project.findMany({ where: { slug: { not: null } }, select: { id: true, slug: true } })).map((p) => [p.slug!, p.id]));
  const execId = users.get("sales.exec@epc.test")!;
  const managerId = users.get("sales.mgr@epc.test")!;
  const financeId = users.get("finance@epc.test")!;
  const opsId = users.get("ops@epc.test")!;
  if (!partner || projects.size === 0) return 0;

  const leads = new Map<string, string>();
  for (const [i, p] of PEOPLE.entries()) {
    const projectId = projects.get(p.project);
    if (!projectId) continue;
    const created = daysFromNow(-(14 - i));
    const lead = await db.lead.create({
      data: {
        name: p.name, phone: `+91${p.phone}`, email: p.email, contactKey: normalise(p.phone), source: p.source, status: p.status,
        notes: `[demo] ${p.note}`, score: 20 + (i % 5) * 15, createdAt: created,
        ownerPartnerId: p.partner ? partner.id : null, ownershipExpiresAt: p.partner ? daysFromNow(60) : null,
        assignedToId: i % 2 === 0 ? execId : managerId, lostReason: p.status === "LOST" ? "Purchased another property" : null,
        firstContactedAt: p.status === "NEW" ? null : daysFromNow(-(13 - i)),
        attribution: p.source === "META_LEAD_FORM" ? { utm_source: "facebook", utm_medium: "paid", utm_campaign: "worli-launch-demo" } : undefined,
      },
    });
    leads.set(p.phone, lead.id);
    await db.leadProjectInterest.create({ data: { leadId: lead.id, projectId } });
    await db.consentRecord.create({
      data: { leadId: lead.id, subjectKey: lead.contactKey, type: "CONTACT", granted: true, textVersion: "demo-v1", source: p.source === "PARTNER" ? "partner-form" : "website-form" },
    });
    await db.leadAssignment.create({ data: { leadId: lead.id, assigneeId: i % 2 === 0 ? execId : managerId, assignedById: managerId, method: "manual" } });
    const history: [string | null, typeof p.status][] = [[null, "NEW"]];
    const order = ["NEW", "CONTACTED", "QUALIFIED", "SITE_VISIT", "NEGOTIATION", "BOOKED"] as const;
    const upTo = p.status === "LOST" ? 1 : order.indexOf(p.status as (typeof order)[number]);
    for (let s = 1; s <= upTo; s++) history.push([order[s - 1]!, order[s]!]);
    if (p.status === "LOST") history.push(["CONTACTED", "LOST"]);
    for (const [k, [from, to]] of history.entries()) {
      await db.leadStatusHistory.create({ data: { leadId: lead.id, fromStatus: from as never, toStatus: to, actorId: execId, createdAt: daysFromNow(-(13 - i) + k) } });
    }
    await db.leadActivity.createMany({
      data: [
        { leadId: lead.id, actorId: execId, kind: "note", body: "Introduced the project and shared the brochure.", createdAt: daysFromNow(-(12 - i)) },
        { leadId: lead.id, actorId: execId, kind: "call", body: "Call completed; customer asked for a callback after the weekend.", createdAt: daysFromNow(-(8 - Math.min(i, 6))) },
      ],
    });
    if (!["BOOKED", "LOST"].includes(p.status)) {
      await db.task.create({ data: { leadId: lead.id, assigneeId: execId, title: `Follow up with ${p.name.split(" ")[0]}`, dueAt: daysFromNow(i % 3 === 0 ? -1 : 2 + (i % 4)) } });
    }
  }

  const visitRows: [string, "SCHEDULED" | "COMPLETED" | "REQUESTED", number][] = [
    ["9820011002", "SCHEDULED", 3], ["9820011007", "SCHEDULED", 5], ["9820011001", "COMPLETED", -4], ["9820011003", "COMPLETED", -9], ["9820011004", "REQUESTED", 0],
  ];
  for (const [phone, status, offset] of visitRows) {
    const lead = leads.get(phone);
    const person = PEOPLE.find((x) => x.phone === phone)!;
    const projectId = projects.get(person.project);
    if (!lead || !projectId) continue;
    const visit = await db.siteVisit.create({
      data: { leadId: lead, projectId, status, scheduledAt: status === "REQUESTED" ? null : daysFromNow(offset, 10), outcome: status === "COMPLETED" ? "Liked the layout; discussing with family." : null },
    });
    await db.visitEvent.create({ data: { visitId: visit.id, kind: status.toLowerCase(), actorId: execId } });
  }

  const meera = leads.get("9820011003");
  const aureliaId = projects.get("aurelia-park-towers");
  if (meera && aureliaId) {
    const unit = await db.unit.findFirst({ where: { projectId: aureliaId, status: "BOOKED" }, orderBy: { code: "asc" } });
    if (unit) {
      const price = unit.pricePaise ?? BigInt(0);
      const booking = await db.booking.create({
        data: {
          reference: "EPC-DEMO-0001", leadId: meera, projectId: aureliaId, unitId: unit.id, status: "BUILDER_CONFIRMED",
          agreedPricePaise: price, requestedById: execId, confirmedById: opsId, confirmedAt: daysFromNow(-3),
        },
      });
      await db.bookingEvent.createMany({
        data: [
          { bookingId: booking.id, kind: "requested", actorId: execId, createdAt: daysFromNow(-6) },
          { bookingId: booking.id, kind: "held", actorId: execId, createdAt: daysFromNow(-6) },
          { bookingId: booking.id, kind: "builder_confirmed", actorId: opsId, createdAt: daysFromNow(-3) },
        ],
      });
      const rule = await db.commissionRule.create({ data: { projectId: aureliaId, name: "Standard partner commission (demo)", enabled: true } });
      const version = await db.commissionRuleVersion.create({
        data: { ruleId: rule.id, number: 1, rateBps: 200, trigger: "BOOKING", approvedById: opsId, effectiveFrom: daysFromNow(-30) },
      });
      const amount = (price * BigInt(200) + BigInt(5000)) / BigInt(10000);
      const claim = await db.commissionClaim.create({
        data: {
          partnerId: partner.id, bookingId: booking.id, leadId: meera, ruleVersionId: version.id, status: "SUBMITTED", amountPaise: amount,
          snapshot: { basisPaise: price.toString(), rateBps: 200, trigger: "BOOKING", ruleVersionId: version.id },
          submittedById: execId,
        },
      });
      await db.commissionEvent.create({ data: { claimId: claim.id, kind: "submitted", actorId: execId, deltaPaise: amount } });
    }
  }

  const partnerUserId = partner.userId;
  await db.notification.createMany({
    data: [
      { userId: partnerUserId, kind: "lead.assigned", title: "Your lead Aditi Deshmukh moved to Negotiation", href: "/partner/leads", dedupeKey: "demo-1" },
      { userId: partnerUserId, kind: "visit.scheduled", title: "Site visit scheduled for Rahul Bhatia", href: "/partner/visits", dedupeKey: "demo-2" },
      { userId: partnerUserId, kind: "commission.submitted", title: "Commission claim submitted for Meera Pillai", href: "/partner/commissions", dedupeKey: "demo-3" },
    ],
  });
  await db.notification.createMany({
    data: [
      { userId: execId, kind: "task.due", title: "Follow-up due today: Aditi", href: "/admin/leads", dedupeKey: "demo-e1" },
      { userId: financeId, kind: "claim.pending", title: "1 commission claim awaiting approval", href: "/admin/finance", dedupeKey: "demo-f1" },
    ],
  });

  return PEOPLE.length;
}
