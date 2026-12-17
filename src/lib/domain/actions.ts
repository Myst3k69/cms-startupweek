/**
 * Actions métier transverses = le « moteur d'automatisations » du CRM.
 *
 * En mode démo elles s'exécutent dans le navigateur sur le store ; en production,
 * la même logique vit côté serveur (route handlers + triggers SQL) et le store
 * reçoit les lignes via la synchro. Chaque action journalise dans la timeline.
 *
 * Elles remplacent les workflows n8n (accusés de réception, statuts candidature)
 * et comblent les manques identifiés : acompte/solde, relances, convocations,
 * questionnaires, accusé de réception des réclamations.
 */
import { crm, findById } from "@/lib/store";
import type {
  Application,
  ApplicationStatus,
  AssignmentStatus,
  Enrollment,
  EnrollmentSource,
  Persona,
  Contact,
  EmailTemplate,
  EntityRef,
  ID,
  Invoice,
  InvoiceKind,
  LineItem,
  Organization,
  PaymentMethod,
  Priority,
  Submission,
  TaskKind,
  TemplateCategory,
} from "./types";
import { contactName, invoiceBalance, invoiceTotal } from "./selectors";
import { date, money } from "@/lib/format";
import { labelOf, APPLICATION_STATUSES } from "./constants";
import { normalizeEmail, uid } from "@/lib/utils";
import { fillEmailTemplate } from "@/lib/email-template";
import { remoteSync } from "@/lib/data/sync";
import { defaultBalanceDueMs, defaultDepositDueMs } from "./schedule";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const nowMs = () => Date.now();

/* ───────────────────────────── Emails ───────────────────────────── */

/**
 * Modèle d'email d'une catégorie. Avec un mot-clé, la recherche est stricte (aucun modèle
 * ⇒ undefined, l'appelant fournit alors un sujet/corps par défaut) : jamais le mauvais email.
 */
export function findTemplate(category: TemplateCategory, keyword?: string): EmailTemplate | undefined {
  const list = crm().emailTemplates.filter((t) => t.category === category);
  if (!keyword) return list[0];
  const k = keyword.toLowerCase();
  return list.find((t) => `${t.name} ${t.subject}`.toLowerCase().includes(k));
}

/** Règlement à indiquer dans un email : lien de paiement Stripe, sinon virement (IBAN + référence). */
export function paymentText(inv: { stripePaymentLink?: string; number?: string } | undefined): string {
  if (inv?.stripePaymentLink) return inv.stripePaymentLink;
  const iban = crm().settings.iban;
  return iban ? `par virement sur le compte ${iban}${inv?.number ? ` (référence ${inv.number})` : ""}` : "";
}

/**
 * Envoie un email à partir d'un modèle + variables (texte brut, échappé à l'envoi).
 * Base connectée : l'email part dans la file d'envoi (statut « programme », heure =
 * maintenant ou plus tard) ; le serveur l'envoie, puis note « envoyé » / « erreur »
 * et journalise sur l'élément lié. Mode démo : marqué envoyé et journalisé aussitôt.
 */
export function sendEmail(opts: {
  to: string;
  templateId?: ID;
  template?: EmailTemplate;
  subject?: string;
  body?: string;
  vars?: Record<string, string | number | undefined>;
  related?: EntityRef;
  scheduledAt?: string;
}) {
  const tpl = opts.template ?? (opts.templateId ? findById("emailTemplates", opts.templateId) : undefined);
  const vars = opts.vars ?? {};
  const subject = fillEmailTemplate(opts.subject ?? tpl?.subject ?? "(sans objet)", vars).replace(/\s+/g, " ").trim();
  const body = fillEmailTemplate(opts.body ?? tpl?.body ?? "", vars);
  const scheduled = Boolean(opts.scheduledAt && new Date(opts.scheduledAt).getTime() > nowMs());
  const live = remoteSync.active;
  const msg = crm().create(
    "emails",
    {
      to: normalizeEmail(opts.to),
      subject,
      body,
      templateId: tpl?.id,
      status: live || scheduled ? "programme" : "envoye",
      scheduledAt: scheduled ? opts.scheduledAt : live ? iso(nowMs()) : undefined,
      sentAt: live || scheduled ? undefined : iso(nowMs()),
      related: opts.related,
    },
    { log: false },
  );
  // Base connectée : le serveur journalise l'envoi réel (ou l'échec) sur l'élément lié.
  if (opts.related && (!live || scheduled)) {
    crm().log({ kind: "email", entity: opts.related.entity, entityId: opts.related.id, actorId: crm().sessionUserId, summary: `${scheduled ? "Email programmé" : "Email envoyé"} : « ${subject} »` });
  }
  return msg;
}

/* ───────────────────────────── Tâches ───────────────────────────── */

export function createTask(opts: { title: string; kind: TaskKind; dueInDays?: number; dueAt?: string; priority?: Priority; assigneeId?: ID; related?: EntityRef; automated?: boolean; notes?: string }) {
  return crm().create(
    "tasks",
    {
      title: opts.title,
      kind: opts.kind,
      priority: opts.priority ?? "normale",
      dueAt: opts.dueAt ?? iso(nowMs() + (opts.dueInDays ?? 1) * DAY),
      assigneeId: opts.assigneeId ?? crm().sessionUserId,
      related: opts.related,
      automated: opts.automated ?? false,
      notes: opts.notes,
    },
    { log: false },
  );
}

export function completeTask(id: ID) {
  crm().update("tasks", id, { doneAt: iso(nowMs()) });
}

/* ───────────────────────────── Suppression d'un contact ───────────────────────────── */

export interface ContactDeletionBlockers {
  invoices: number;
  quotes: number;
  deals: number;
  enrollments: number;
  attendances: number;
}

/**
 * Éléments qui interdisent la suppression d'un contact : pièces comptables (une facture émise se conserve,
 * la base la protège : on émet un avoir), devis, affaires, accès Academy et émargements (preuves Qualiopi).
 * Ce n'est pas une règle de confort : sans ce garde-fou la base refuserait ou emporterait ces lignes en cascade.
 */
export function contactDeletionBlockers(contactId: ID): ContactDeletionBlockers {
  const s = crm();
  return {
    invoices: s.invoices.filter((r) => r.contactId === contactId).length,
    quotes: s.quotes.filter((r) => r.contactId === contactId).length,
    deals: s.deals.filter((r) => r.contactId === contactId).length,
    enrollments: s.enrollments.filter((r) => r.contactId === contactId).length,
    attendances: s.attendances.filter((r) => r.contactId === contactId).length,
  };
}

export type DeleteContactResult = { ok: true; applications: number; submissions: number; tasks: number } | { ok: false; blockers: ContactDeletionBlockers };

/**
 * Supprime définitivement un contact et ce qui n'a aucun sens sans lui : ses candidatures, ses demandes
 * entrantes et les tâches rattachées à l'un de ces éléments. En base, les demandes seraient seulement
 * détachées (contact_id → null) et les tâches resteraient orphelines : on les retire donc explicitement.
 * Refuse (sans rien supprimer) si le contact a des pièces comptables, devis, affaires, accès Academy ou émargements.
 */
export function deleteContact(contactId: ID): DeleteContactResult {
  const s = crm();
  const contact = findById("contacts", contactId);
  if (!contact) return { ok: true, applications: 0, submissions: 0, tasks: 0 };
  const blockers = contactDeletionBlockers(contactId);
  if (Object.values(blockers).some((n) => n > 0)) return { ok: false, blockers };

  const applications = s.applications.filter((a) => a.contactId === contactId);
  const submissions = s.submissions.filter((x) => x.contactId === contactId);
  const relatedIds = new Set<ID>([contactId, ...applications.map((a) => a.id), ...submissions.map((x) => x.id)]);
  const tasks = s.tasks.filter((t) => t.related && relatedIds.has(t.related.id));

  // Ordre : ce qui dépend du contact d'abord, le contact en dernier.
  for (const t of tasks) s.remove("tasks", t.id);
  for (const x of submissions) s.remove("submissions", x.id);
  for (const a of applications) s.remove("applications", a.id);
  s.remove("contacts", contactId, { log: `Contact supprimé : ${contactName(contact)} (${contact.email})` });
  return { ok: true, applications: applications.length, submissions: submissions.length, tasks: tasks.length };
}

/* ───────────────────────────── Facturation ───────────────────────────── */

/** Numérotation légale séquentielle, sans trou, par année (F-2026-0042). En base : crm.next_document_number(). */
export function nextNumber(kind: "invoice" | "quote"): string {
  const s = crm();
  const year = new Date(nowMs()).getFullYear();
  const prefix = kind === "invoice" ? s.settings.invoicePrefix : s.settings.quotePrefix;
  const list = kind === "invoice" ? s.invoices.map((i) => i.number) : s.quotes.map((q) => q.number);
  const re = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  const max = list.reduce((m, n) => {
    const r = re.exec(n);
    return r ? Math.max(m, Number(r[1])) : m;
  }, 0);
  return `${prefix}-${year}-${String(max + 1).padStart(4, "0")}`;
}

/** TTC → ligne HT (prix B2C affichés TTC ; exonération possible si organisme exonéré). */
export function lineFromTtc(label: string, ttcCents: number, quantity = 1): LineItem {
  const vatRate = crm().settings.vatExempt ? 0 : 20;
  const unit = vatRate ? Math.round(ttcCents / (1 + vatRate / 100)) : ttcCents;
  return { id: uid("li"), label, quantity, unitPriceCents: unit, vatRate };
}

export function createInvoice(data: Omit<Invoice, "id" | "createdAt" | "updatedAt" | "number" | "paidCents" | "remindersSent"> & { number?: string }) {
  const inv = crm().create("invoices", { ...data, number: data.number ?? nextNumber("invoice"), paidCents: 0, remindersSent: 0 }, { log: false });
  crm().log({ kind: "document", entity: "invoices", entityId: inv.id, actorId: crm().sessionUserId, summary: `${inv.kind === "avoir" ? "Avoir" : "Facture"} ${inv.number} émise — ${money(invoiceTotal(inv).ttc)}` });
  if (inv.applicationId) crm().log({ kind: "document", entity: "applications", entityId: inv.applicationId, actorId: crm().sessionUserId, summary: `Facture ${inv.number} émise (${money(invoiceTotal(inv).ttc)})` });
  return inv;
}

/** Plafond légal du 1er règlement quand le stagiaire paie lui-même (art. L.6353-6 du Code du travail). */
const PERSONAL_FIRST_PAYMENT_CAP = 30;

/** Plafond applicable au 1er règlement d'une candidature : 30 % si le stagiaire finance lui-même, sinon 100 %. */
export function maxDepositPercent(app: Pick<Application, "funding"> | undefined): number {
  return app?.funding === "personnel" ? PERSONAL_FIRST_PAYMENT_CAP : 100;
}

/** Part du 1er règlement d'une candidature : échéancier négocié, sinon acompte des CGV (plafonné si le stagiaire paie lui-même). */
export function applicationDepositPercent(app: Pick<Application, "depositPercent" | "funding"> | undefined, defaultPercent: number = crm().settings.depositPercent): number {
  const own = app?.depositPercent;
  const pct = typeof own === "number" && own >= 10 && own <= 100 ? Math.round(own) : defaultPercent;
  return Math.min(pct, maxDepositPercent(app));
}

/** Facture d'acompte (CGV : 30 %, ou part négociée) ou de solde (le reste) pour une candidature. */
export function createApplicationInvoice(applicationId: ID, kind: Extract<InvoiceKind, "acompte" | "solde">) {
  const s = crm();
  const app = findById("applications", applicationId);
  if (!app) return undefined;
  const ev = findById("events", app.eventId);
  if (!ev) return undefined;
  const already = s.invoices.find((i) => i.applicationId === app.id && i.kind === kind && i.status !== "annulee");
  if (already) return already;
  const depositPct = applicationDepositPercent(app);
  const pct = kind === "acompte" ? depositPct : 100 - depositPct;
  if (pct <= 0) return undefined; // règlement en une fois : pas de facture de solde
  // Les montants se calculent sur le prix de la session, sauf montant dû déjà figé sur la candidature.
  const base = app.amountDueCents || ev.priceCents;
  const deposit = Math.round((base * depositPct) / 100);
  const ttc = kind === "acompte" ? deposit : base - deposit; // le solde absorbe l'éventuel centime d'arrondi
  const now = nowMs();
  const depositDue = app.depositDueAt ? Date.parse(app.depositDueAt) : defaultDepositDueMs(app, now);
  const due =
    kind === "acompte"
      ? depositDue
      : app.balanceDueAt
        ? Date.parse(app.balanceDueAt)
        : Math.max(
            now + 7 * DAY,
            defaultBalanceDueMs(ev, { personal: app.funding === "personnel", balanceDaysBefore: s.settings.balanceDaysBefore, notBeforeMs: depositDue }),
          );
  const stripe = s.settings.stripeConnected;
  const inv = createInvoice({
    kind,
    status: "emise",
    contactId: app.contactId,
    applicationId: app.id,
    eventId: ev.id,
    issuedAt: iso(now),
    dueAt: iso(due),
    lines: [lineFromTtc(`${kind === "acompte" ? `Acompte ${pct} %` : `Solde ${pct} %`} — ${ev.name} (${ev.code})`, ttc)],
    preferredMethod: stripe ? "stripe" : "virement",
    // Lien de paiement uniquement si Stripe est réellement connecté (sinon l'email n'aurait qu'un lien factice).
    ...(stripe ? { stripePaymentLink: `https://buy.stripe.com/test_${uid("pl").slice(3)}` } : {}),
  });
  s.update("applications", app.id, { amountDueCents: base, invoiceId: app.invoiceId ?? inv.id });
  return inv;
}

/** Enregistre un paiement et met à jour la facture + la candidature liée. */
export function recordPayment(invoiceId: ID, amountCents: number, method: PaymentMethod, reference: string, opts?: { receivedAt?: string }) {
  const s = crm();
  const inv = findById("invoices", invoiceId);
  if (!inv) return undefined;
  const pay = s.create(
    "payments",
    {
      invoiceId,
      amountCents,
      receivedAt: opts?.receivedAt ?? iso(nowMs()),
      method,
      status: "reussi",
      reference,
      feeCents: method === "stripe" ? Math.round(amountCents * 0.015 + 25) : 0,
    },
    { log: false },
  );
  const paid = inv.paidCents + amountCents;
  const total = invoiceTotal(inv).ttc;
  s.update("invoices", inv.id, { paidCents: paid, status: paid >= total ? "payee" : "partielle" });
  s.log({ kind: "paiement", entity: "invoices", entityId: inv.id, actorId: s.sessionUserId, summary: `Paiement reçu ${money(amountCents)} (${method}) — ${inv.number}` });
  if (inv.applicationId) {
    const app = findById("applications", inv.applicationId);
    if (app) {
      const newPaid = app.amountPaidCents + amountCents;
      s.update("applications", app.id, { amountPaidCents: newPaid });
      s.log({ kind: "paiement", entity: "applications", entityId: app.id, actorId: s.sessionUserId, summary: `Paiement ${money(amountCents)} reçu (${inv.kind})` });
      // Acompte réglé ⇒ inscription confirmée (statut « Inscrite (payée) »).
      if (inv.kind === "acompte" && paid >= total && app.status === "acceptee") changeApplicationStatus(app.id, "inscrite");
    }
  }
  return pay;
}

/** Relance d'impayé (J+3 / J+10 / mise en demeure). */
export function sendInvoiceReminder(invoiceId: ID) {
  const s = crm();
  const inv = findById("invoices", invoiceId);
  if (!inv) return;
  const contact = findById("contacts", inv.contactId);
  const org = findById("organizations", inv.orgId);
  const to = contact?.email ?? org?.billingEmail;
  if (!to) return;
  const tpl = findTemplate("facturation", "relance");
  sendEmail({
    to,
    template: tpl,
    subject: tpl ? undefined : "Rappel — facture {{numero_facture}}",
    body: tpl ? undefined : `Bonjour,\n\nSauf erreur de notre part, la facture {{numero_facture}} d'un montant de {{montant}} arrivée à échéance le {{date_echeance}} reste à régler.\nLien de paiement : {{lien_paiement}}\n\nL'équipe StartupWeek`,
    vars: {
      prenom: contact?.firstName ?? "",
      numero: inv.number,
      numero_facture: inv.number,
      montant: money(invoiceBalance(inv), true),
      echeance: date(inv.dueAt, "d MMMM yyyy"),
      date_echeance: date(inv.dueAt, "d MMMM yyyy"),
      lien_paiement: paymentText(inv),
    },
    related: { entity: "invoices", id: inv.id },
  });
  s.update("invoices", inv.id, { remindersSent: inv.remindersSent + 1, lastReminderAt: iso(nowMs()) });
}

/* ───────────────────────────── Candidatures ───────────────────────────── */

/**
 * Changement de statut d'une candidature + automatisations associées :
 * - acceptée → facture d'acompte + email d'acceptation (présentiel / distanciel) + tâche de suivi ;
 * - inscrite → contact « participant », facture de solde, tâche convocation ;
 * - refusée → email de refus bienveillant (manquait dans n8n) ;
 * - hors cible → aucun email : le candidat n'est pas refusé et reste contactable (autre prestation, budget débloqué plus tard…) ;
 * - no-show → aucun email : le candidat ne s'est pas présenté à l'entretien, il reste joignable (relance, nouveau créneau) ;
 * - en veille → aucun email : projet à recontacter plus tard, la candidature sort du pipeline sans décision ;
 * - entretien → tâche de préparation.
 */
export function changeApplicationStatus(applicationId: ID, status: ApplicationStatus): boolean {
  const s = crm();
  const app = findById("applications", applicationId);
  if (!app || app.status === status) return false;
  const contact = findById("contacts", app.contactId);
  const ev = findById("events", app.eventId);
  const now = nowMs();
  // « Alerte capacité » (reprise d'Airtable) : jamais plus d'inscrits que de places, quel que soit le déclencheur
  // (glisser-déposer, paiement Stripe ou virement reçu…). En base : trigger équivalent sur crm.applications.
  if (status === "inscrite" && ev) {
    const enrolled = s.applications.filter((a) => a.eventId === ev.id && a.status === "inscrite" && a.id !== app.id).length;
    if (enrolled >= ev.capacity) {
      s.log({ kind: "systeme", entity: "applications", entityId: app.id, summary: `Inscription bloquée : ${ev.code} est complète (${enrolled}/${ev.capacity}) — à arbitrer (liste d'attente ou autre session)` });
      createTask({ title: `Session complète — arbitrer l'inscription de ${contactName(contact)} (${ev.code})`, kind: "admin", priority: "haute", dueInDays: 1, related: { entity: "applications", id: app.id }, automated: true });
      return false;
    }
  }
  const patch: Partial<Application> = { status };
  if (["acceptee", "refusee", "hors_cible"].includes(status)) patch.decisionAt = iso(now);
  if (status === "hors_cible") patch.leadStage = "out_of_scope";
  s.update("applications", app.id, patch, { log: `Statut : ${labelOf(APPLICATION_STATUSES, app.status)} → ${labelOf(APPLICATION_STATUSES, status)}`, kind: "statut" });
  const vars = {
    prenom: contact?.firstName,
    nom: contact?.lastName,
    session: ev?.name,
    code_session: ev?.code,
    date_debut: ev ? date(ev.startAt, "d MMMM yyyy") : "",
    date_fin: ev ? date(ev.endAt, "d MMMM yyyy") : "",
    duree: ev ? `${ev.durationHours} h` : "",
    lieu: ev?.city,
    montant_acompte: ev ? money(Math.round(((app.amountDueCents || ev.priceCents) * applicationDepositPercent(app)) / 100)) : "",
  };
  const related = { entity: "applications" as const, id: app.id };

  if (status === "acceptee") {
    // Pas de facture ni de demande d'acompte ici : le règlement n'est exigible qu'après la signature du contrat
    // et l'expiration du délai de rétractation (art. L.6353-5 et L.6353-6). La facture d'acompte se crée à la main
    // depuis la carte Paiement de la candidature.
    if (contact) {
      const tpl = findTemplate("candidature", ev?.mode === "distanciel" ? "distanciel" : "présentiel") ?? findTemplate("candidature", "accept");
      sendEmail({ to: contact.email, template: tpl, vars, related });
    }
  }
  if (status === "inscrite") {
    if (contact) s.update("contacts", contact.id, { lifecycle: "participant" });
    createApplicationInvoice(app.id, "solde");
    // StartupWeek Academy : accès automatique aux formations liées à la session.
    enrollFromApplication(app.id);
    if (ev) {
      const d = new Date(ev.startAt).getTime() - 7 * DAY;
      createTask({ title: `Envoyer la convocation — ${contactName(contact)} (${ev.code})`, kind: "qualiopi", dueAt: iso(Math.max(now + DAY, d)), related, automated: true });
    }
  }
  if (status === "refusee" && contact) {
    const tpl = findTemplate("candidature", "refus");
    if (tpl) sendEmail({ to: contact.email, template: tpl, vars, related });
  }
  if (status === "entretien") {
    createTask({ title: `Préparer l'entretien — ${contactName(contact)}`, kind: "rdv", dueInDays: 2, related, automated: true });
  }
  if (status === "desistee" && ev) {
    s.log({ kind: "systeme", entity: "events", entityId: ev.id, summary: `Place libérée (désistement de ${contactName(contact)})` });
  }
  if (status === "desistee") suspendApplicationEnrollments(app.id);
  return true;
}

/** Convocation (indicateur Qualiopi 9) : email + horodatage. */
export function sendConvocation(applicationId: ID) {
  const s = crm();
  const app = findById("applications", applicationId);
  const contact = app && findById("contacts", app.contactId);
  const ev = app && findById("events", app.eventId);
  if (!app || !contact || !ev) return;
  sendEmail({
    to: contact.email,
    template: findTemplate("qualiopi", "convocation"),
    subject: findTemplate("qualiopi", "convocation") ? undefined : `Convocation — ${ev.name}`,
    body: findTemplate("qualiopi", "convocation") ? undefined : "Bonjour {{prenom}},\n\nVous êtes convoqué(e) à la session {{session}} qui débute le {{date_debut}} ({{lieu}}).\nProgramme, horaires, accès et règlement intérieur en pièce jointe.\n\nL'équipe StartupWeek",
    vars: { prenom: contact.firstName, session: ev.name, date_debut: date(ev.startAt, "d MMMM yyyy"), date_fin: date(ev.endAt, "d MMMM yyyy"), duree: `${ev.durationHours} h`, lieu: ev.city, code_session: ev.code },
    related: { entity: "applications", id: app.id },
  });
  s.update("applications", app.id, { convocationSentAt: iso(nowMs()) });
}

/**
 * Envoi manuel de la convention / du contrat de formation : email avec le lien personnel (`{{lien_document}}`,
 * page publique du jeton de la candidature) + horodatage. Le lien n'est servi qu'une fois cet envoi enregistré.
 */
export function sendConvention(applicationId: ID) {
  const s = crm();
  const app = findById("applications", applicationId);
  const contact = app && findById("contacts", app.contactId);
  const ev = app && findById("events", app.eventId);
  if (!app || !contact || !ev) return false;
  const tpl = findTemplate("candidature", "convention");
  sendEmail({
    to: contact.email,
    template: tpl,
    subject: tpl ? undefined : "Votre contrat de formation",
    body: tpl
      ? undefined
      : "Bonjour {{prenom}},\n\nSuite à votre inscription à la formation {{session}} (du {{date_debut}} au {{date_fin}}), voici votre contrat de formation à lire et à signer.\n\nConsulter mon contrat : {{lien_document}}\n\nMerci de l'enregistrer en PDF ou de l'imprimer (bouton « Imprimer / PDF » en haut de la page), d'y indiquer votre adresse, de le dater et de le signer en faisant précéder votre signature de la mention manuscrite « Lu et approuvé », puis de nous le renvoyer en réponse à cet email (scan ou photo lisible).\n\nUne question avant de signer ? Répondez simplement à cet email.\n\nBien cordialement,\nL'équipe StartupWeek",
    vars: { prenom: contact.firstName, session: ev.name, date_debut: date(ev.startAt, "d MMMM yyyy"), date_fin: date(ev.endAt, "d MMMM yyyy"), code_session: ev.code },
    related: { entity: "applications", id: app.id },
  });
  s.update("applications", app.id, { agreementSentAt: iso(nowMs()) });
  scheduleAgreementReminder(app.id);
  return true;
}

/** Délai entre l'envoi du contrat et la relance automatique si rien n'est revenu signé. */
export const AGREEMENT_REMINDER_DAYS = 3;
/** Délai de rétractation du stagiaire qui finance lui-même (art. L.6353-5) + 1 jour de marge avant de lui demander un acompte. */
export const WITHDRAWAL_DAYS = 10;
const AGREEMENT_REMINDER_TEMPLATE = "tpl_convention_relance";
const DEPOSIT_TASK_PREFIX = "Demande d'acompte";

/**
 * Programme la relance « contrat non signé » à J+3 (une seule à la fois : un renvoi remplace la précédente).
 * Le serveur n'envoie pas la relance si le contrat a été signé entre-temps (voir email-dispatch).
 */
function scheduleAgreementReminder(applicationId: ID) {
  const s = crm();
  const app = findById("applications", applicationId);
  const contact = app && findById("contacts", app.contactId);
  const ev = app && findById("events", app.eventId);
  if (!app || !contact || !ev || app.agreementSignedAt) return;
  for (const m of s.emails) {
    if (m.templateId === AGREEMENT_REMINDER_TEMPLATE && m.related?.id === app.id && m.status === "programme") s.update("emails", m.id, { status: "brouillon" }, { log: false });
  }
  sendEmail({
    to: contact.email,
    templateId: AGREEMENT_REMINDER_TEMPLATE,
    vars: { prenom: contact.firstName, session: ev.name },
    related: { entity: "applications", id: app.id },
    scheduledAt: iso(nowMs() + AGREEMENT_REMINDER_DAYS * DAY),
  });
}

/**
 * Enregistre (ou annule) la signature du contrat / de la convention.
 * Signé, pour un stagiaire qui finance lui-même : tâche « Demande d'acompte » à J+11 (fin du délai de rétractation de 10 jours
 * + 1 jour de marge). Annulé : la tâche est retirée. La relance programmée est neutralisée côté serveur à l'envoi.
 */
export function setAgreementSigned(applicationId: ID, signed: boolean, log?: string) {
  const s = crm();
  const app = findById("applications", applicationId);
  if (!app) return;
  const now = nowMs();
  s.update("applications", app.id, { agreementSignedAt: signed ? iso(now) : undefined }, { log: log ?? `Convention ${signed ? "signée" : "signature annulée"}`, kind: "document" });
  const open = s.tasks.filter((t) => t.related?.id === app.id && t.automated && t.title.startsWith(DEPOSIT_TASK_PREFIX) && !t.doneAt);
  if (!signed) {
    for (const t of open) s.remove("tasks", t.id, { log: false });
    return;
  }
  if (app.funding !== "personnel" || open.length) return;
  const contact = findById("contacts", app.contactId);
  createTask({
    title: `${DEPOSIT_TASK_PREFIX} — ${contactName(contact)} (délai de rétractation écoulé)`,
    kind: "paiement",
    dueAt: iso(now + (WITHDRAWAL_DAYS + 1) * DAY),
    priority: "haute",
    related: { entity: "applications", id: app.id },
    automated: true,
    notes: "Contrat signé : le délai de rétractation de 10 jours est écoulé. Carte « Paiement » de la candidature → « Facture et demande d'acompte ».",
  });
}

/** Termine la tâche « Demande d'acompte » d'une candidature (facture créée). */
export function completeDepositTask(applicationId: ID) {
  for (const t of crm().tasks) if (t.related?.id === applicationId && t.automated && t.title.startsWith(DEPOSIT_TASK_PREFIX) && !t.doneAt) completeTask(t.id);
}

/* ───────────────────────────── Demandes entrantes ───────────────────────────── */

/** Rattache une demande à un contact existant (email normalisé) ou en crée un — sans écraser tags ni cycle de vie. */
export function ensureContactFromSubmission(sub: Submission): ID {
  const s = crm();
  const email = normalizeEmail(sub.email);
  const existing = s.contacts.find((c) => normalizeEmail(c.email) === email);
  if (existing) {
    const tags = Array.from(new Set([...existing.tags, ...(sub.type === "digital_starter_kit" ? ["Digital Starter Kit"] : []), ...(sub.type === "newsletter" ? ["Newsletter"] : [])]));
    s.update("contacts", existing.id, { tags, lastContactAt: sub.receivedAt, consent: { ...existing.consent, marketing: existing.consent.marketing || sub.consent.marketing, marketingAt: sub.consent.marketing ? sub.receivedAt : existing.consent.marketingAt } });
    return existing.id;
  }
  const [firstName, ...rest] = sub.name.split(" ");
  const c = s.create(
    "contacts",
    {
      firstName: firstName ?? sub.name,
      lastName: rest.join(" "),
      email,
      phone: sub.phone,
      lifecycle: "lead",
      source: SOURCE_BY_TYPE[sub.type],
      utm: sub.utm,
      tags: sub.type === "digital_starter_kit" ? ["Digital Starter Kit"] : sub.type === "newsletter" ? ["Newsletter"] : [],
      consent: sub.consent,
      score: 20,
      lastContactAt: sub.receivedAt,
    },
    { log: `Contact créé depuis le formulaire « ${sub.type} »` },
  );
  return c.id;
}

const SOURCE_BY_TYPE: Record<Submission["type"], Contact["source"]> = {
  candidature: "site_candidature",
  contact: "site_contact",
  entreprise: "site_entreprise",
  accompagnement: "site_accompagnement",
  partenariat: "site_partenariat",
  digital_starter_kit: "digital_starter_kit",
  reclamation: "site_contact",
  newsletter: "newsletter",
};

const orgKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(sas|sasu|sarl|eurl|sa)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Retrouve une organisation par nom normalisé (« ACME SAS » = « Acmé ») ou la crée. */
export function ensureOrganization(name: string, type: Organization["type"]): ID {
  const s = crm();
  const key = orgKey(name);
  const existing = s.organizations.find((o) => orgKey(o.name) === key);
  if (existing) return existing.id;
  return s.create("organizations", { name: name.trim(), type, status: "prospect", tags: [], ownerId: s.sessionUserId }, { log: "Organisation créée depuis une demande entrante" }).id;
}

/** Qualifie une demande : contact + opportunité (entreprise / partenariat / accompagnement), organisation rattachée. */
export function convertSubmission(subId: ID, to: "contact" | "deal") {
  const s = crm();
  const sub = findById("submissions", subId);
  if (!sub) return;
  const contactId = sub.contactId ?? ensureContactFromSubmission(sub);
  const orgId = sub.orgId ?? (sub.company ? ensureOrganization(sub.company, sub.type === "partenariat" ? "autre" : "entreprise") : undefined);
  if (orgId) {
    const c = findById("contacts", contactId);
    if (c && !c.orgId) s.update("contacts", c.id, { orgId });
  }
  const patch: Partial<Submission> = { contactId, orgId, status: "convertie", answeredAt: sub.answeredAt ?? iso(nowMs()) };
  if (to === "deal" && !sub.dealId) {
    const type = sub.type === "partenariat" ? "partenariat" : sub.type === "accompagnement" ? "accompagnement" : "entreprise";
    const deal = s.create(
      "deals",
      {
        title: `${sub.company ?? sub.name} — ${sub.fields.serviceName ?? sub.fields.format ?? sub.type}`,
        type,
        stage: "qualification",
        amountCents: 0,
        probability: 20,
        contactId,
        orgId,
        ownerId: sub.assigneeId ?? s.sessionUserId,
        source: SOURCE_BY_TYPE[sub.type],
        submissionId: sub.id,
        nextStep: "Appel de découverte",
      },
      { log: "Opportunité créée depuis une demande entrante" },
    );
    patch.dealId = deal.id;
  }
  s.update("submissions", sub.id, patch, { log: to === "deal" ? "Demande convertie en opportunité" : "Demande qualifiée en contact", kind: "statut" });
}

/* ───────────────────────────── Réclamations ───────────────────────────── */

/** Accusé de réception (engagement 48h ouvrées — indicateur 31). */
export function acknowledgeComplaint(id: ID) {
  const s = crm();
  const c = findById("complaints", id);
  if (!c) return;
  const contact = findById("contacts", c.contactId);
  if (contact) {
    sendEmail({
      to: contact.email,
      template: findTemplate("qualiopi", "réclamation") ?? findTemplate("accuse_reception", "réclamation"),
      subject: findTemplate("qualiopi", "réclamation") ?? findTemplate("accuse_reception", "réclamation") ? undefined : "Votre réclamation {{numero_reclamation}} : accusé de réception",
      body:
        findTemplate("qualiopi", "réclamation") ?? findTemplate("accuse_reception", "réclamation")
          ? undefined
          : "Bonjour {{prenom}},\n\nNous accusons réception de votre réclamation {{numero_reclamation}} du {{date_reception}}. Elle est en cours d'analyse ; nous revenons vers vous rapidement.\n\nL'équipe StartupWeek",
      vars: { prenom: contact.firstName, numero_reclamation: c.number, date_reception: date(c.receivedAt) },
      related: { entity: "complaints", id: c.id },
    });
  }
  s.update("complaints", c.id, { ackAt: iso(nowMs()), status: c.status === "recue" ? "accusee" : c.status }, { log: `Accusé de réception envoyé (${c.number})`, kind: "statut" });
}

export function nextComplaintNumber(): string {
  const year = new Date(nowMs()).getFullYear();
  const max = crm().complaints.reduce((m, c) => {
    const r = new RegExp(`^REC-${year}-(\\d+)$`).exec(c.number);
    return r ? Math.max(m, Number(r[1])) : m;
  }, 0);
  return `REC-${year}-${String(max + 1).padStart(3, "0")}`;
}


/* ───────────────────────────── Logistique des sessions ───────────────────────────── */

/**
 * Retenir un lieu pour une session : l'option passe « Retenu », la session pointe vers le lieu,
 * et le devis du lieu devient une dépense engagée (créée depuis le montant de l'option si besoin,
 * avec un échéancier acompte 30 % / solde à J-30).
 */
export function retainVenue(optionId: ID, opts: { showOnSession: boolean }): { expenseCreated: boolean; otherOptions: number } {
  const s = crm();
  const o = findById("venueOptions", optionId);
  if (!o) return { expenseCreated: false, otherOptions: 0 };
  const ev = findById("events", o.eventId);
  const venue = findById("venues", o.venueId);
  if (!ev || !venue) return { expenseCreated: false, otherOptions: 0 };

  // Un seul lieu retenu par session : l'ancien redevient « Option posée ».
  s.venueOptions
    .filter((x) => x.eventId === ev.id && x.stage === "retenu" && x.id !== o.id)
    .forEach((x) => s.update("venueOptions", x.id, { stage: "option" }, { log: false }));
  s.update("venueOptions", o.id, { stage: "retenu" }, { log: `Lieu retenu pour ${ev.code}`, kind: "statut" });
  s.update("events", ev.id, { venueId: venue.id, ...(opts.showOnSession ? { venue: venue.name } : {}) }, { log: `Lieu retenu : ${venue.name}`, kind: "statut" });
  if (venue.status === "repere" || venue.status === "en_contact") s.update("venues", venue.id, { status: "valide" }, { log: `Retenu pour ${ev.code}`, kind: "statut" });

  let expenseCreated = false;
  const now = nowMs();
  const schedule = (amount: number) => {
    const deposit = Math.round(amount * 0.3);
    return [
      { id: uid("inst"), label: "Acompte 30 %", amountCents: deposit, dueAt: iso(now + 7 * DAY) },
      // Solde à J-30, jamais avant le lendemain de l'acompte (session proche).
      { id: uid("inst"), label: "Solde", amountCents: amount - deposit, dueAt: iso(Math.max(now + 8 * DAY, Date.parse(ev.startAt) - 30 * DAY)) },
    ];
  };
  const existing = s.expenses.find((e) => e.eventId === ev.id && e.venueId === venue.id && e.category === "lieu" && e.status !== "refuse");
  if (existing) {
    const patch = {
      ...(existing.status !== "accepte" ? { status: "accepte" as const } : {}),
      ...(existing.installments.length === 0 && existing.amountCents > 0 ? { installments: schedule(existing.amountCents) } : {}),
    };
    if (Object.keys(patch).length) s.update("expenses", existing.id, patch, { log: "Devis du lieu accepté", kind: "statut" });
  } else if (o.quotedCents) {
    s.create(
      "expenses",
      {
        eventId: ev.id,
        category: "lieu",
        label: `Location ${venue.name}`,
        supplier: venue.contactName ? `${venue.name} (${venue.contactName})` : venue.name,
        status: "accepte",
        amountCents: o.quotedCents,
        venueId: venue.id,
        installments: schedule(o.quotedCents),
        notes: "Échéancier proposé par défaut : à ajuster selon le contrat du lieu.",
      },
      { log: `Devis du lieu engagé (${money(o.quotedCents)})` },
    );
    expenseCreated = true;
  }
  const otherOptions = s.venueOptions.filter((x) => x.eventId === ev.id && x.id !== o.id && x.stage === "option").length;
  return { expenseCreated, otherOptions };
}

/** Rétroplanning logistique : crée les tâches type manquantes, rattachées à la session. Renvoie le nombre de tâches créées. */
export function generateLogisticsPlan(eventId: ID, playbook: { key: string; days: number; title: string; priority: Priority }[], note: string): number {
  const s = crm();
  const ev = findById("events", eventId);
  if (!ev) return 0;
  const existing = new Set(
    s.tasks.filter((t) => t.related?.entity === "events" && t.related.id === ev.id && t.notes?.startsWith(note)).map((t) => t.notes),
  );
  const start = Date.parse(ev.startAt);
  const now = nowMs();
  let created = 0;
  for (const p of playbook) {
    const tag = `${note} · ${p.key}`;
    if (existing.has(tag)) continue;
    createTask({
      title: `${p.title} — ${ev.code}`,
      kind: "admin",
      priority: p.priority,
      // Étape déjà dépassée : à faire dès demain plutôt qu'une tâche « en retard » dès sa création.
      dueAt: iso(Math.max(start + p.days * DAY, now + DAY)),
      related: { entity: "events", id: ev.id },
      automated: true,
      notes: tag,
    });
    created += 1;
  }
  if (created) s.log({ kind: "systeme", entity: "events", entityId: ev.id, actorId: s.sessionUserId, summary: `Rétroplanning logistique : ${created} tâche${created > 1 ? "s" : ""} créée${created > 1 ? "s" : ""}` });
  return created;
}

/* ───────────────────────────── StartupWeek Academy ───────────────────────────── */

/**
 * Ouvre l'accès d'un contact à une formation. Idempotent : une inscription existante
 * (même formation, même contact) est réactivée et son accès prolongé si besoin.
 * En base : contrainte unique (course_id, contact_id).
 */
export function enrollInCourse(opts: {
  courseId: ID;
  contactId: ID;
  source: EnrollmentSource;
  persona?: Persona;
  eventId?: ID;
  applicationId?: ID;
  cohortId?: ID;
  pathId?: ID;
  invoiceId?: ID;
  /** Début du décompte d'accès (défaut : maintenant). */
  accessFrom?: string;
  /** Fin d'accès imposée (cohorte) ; sinon début + durée d'accès de la formation. */
  expiresAt?: string;
  silent?: boolean;
}): { enrollment: Enrollment; created: boolean } | undefined {
  const s = crm();
  const course = findById("courses", opts.courseId);
  const contact = findById("contacts", opts.contactId);
  if (!course || !contact) return undefined;
  const now = nowMs();
  const from = Math.max(now, opts.accessFrom ? new Date(opts.accessFrom).getTime() : now);
  const expiresAt = opts.expiresAt ?? iso(from + course.accessDays * DAY);
  const existing = s.enrollments.find((e) => e.courseId === course.id && e.contactId === contact.id);
  if (existing) {
    const later = new Date(expiresAt).getTime() > new Date(existing.expiresAt).getTime();
    const reopen = existing.status === "expiree" || existing.status === "suspendue";
    if (!later && !reopen) return { enrollment: existing, created: false };
    s.update(
      "enrollments",
      existing.id,
      {
        status: existing.completedAt ? "terminee" : "active",
        expiresAt: later ? expiresAt : existing.expiresAt,
        eventId: existing.eventId ?? opts.eventId,
        applicationId: existing.applicationId ?? opts.applicationId,
        cohortId: existing.cohortId ?? opts.cohortId,
        invoiceId: existing.invoiceId ?? opts.invoiceId,
      },
      { log: `Accès prolongé jusqu'au ${date(later ? expiresAt : existing.expiresAt)}`, kind: "statut" },
    );
    return { enrollment: findById("enrollments", existing.id)!, created: false };
  }
  const app = opts.applicationId ? findById("applications", opts.applicationId) : undefined;
  const enrollment = s.create(
    "enrollments",
    {
      courseId: course.id,
      contactId: contact.id,
      source: opts.source,
      status: "active",
      persona: opts.persona ?? app?.persona ?? "non_tech",
      eventId: opts.eventId,
      applicationId: opts.applicationId,
      cohortId: opts.cohortId,
      pathId: opts.pathId,
      invoiceId: opts.invoiceId,
      grantedAt: iso(now),
      expiresAt,
      progressPercent: 0,
      timeSpentMinutes: 0,
    },
    { log: `Accès ouvert à « ${course.title} »` },
  );
  s.log({ kind: "systeme", entity: "contacts", entityId: contact.id, actorId: s.sessionUserId, summary: `Accès StartupWeek Academy : « ${course.title} » jusqu'au ${date(expiresAt)}` });
  if (!opts.silent) {
    sendEmail({
      to: contact.email,
      subject: "Votre accès à StartupWeek Academy : {{formation}}",
      body:
        "Bonjour {{prenom}},\n\nVotre accès à la formation « {{formation}} » est ouvert jusqu'au {{date_fin}}.\nRetrouvez-la dans votre espace : {{lien_espace}}\n\nLes leçons se débloquent au fil de votre progression. Une question ? Répondez simplement à cet email.\n\nL'équipe StartupWeek",
      vars: { prenom: contact.firstName, formation: course.title, date_fin: date(expiresAt, "d MMMM yyyy"), lien_espace: "https://www.startupweek.tech/mon-espace" },
      related: { entity: "enrollments", id: enrollment.id },
    });
  }
  return { enrollment, created: true };
}

/** Candidature « inscrite » : accès aux formations liées à sa session (6 mois après la fin de la session). */
export function enrollFromApplication(applicationId: ID): number {
  const s = crm();
  const app = findById("applications", applicationId);
  if (!app) return 0;
  const ev = findById("events", app.eventId);
  let created = 0;
  for (const course of s.courses) {
    if (course.status === "archivee" || !course.eventIds.includes(app.eventId)) continue;
    const r = enrollInCourse({ courseId: course.id, contactId: app.contactId, source: "session", persona: app.persona, eventId: app.eventId, applicationId: app.id, accessFrom: ev?.endAt });
    if (r?.created) created++;
  }
  return created;
}

/** Rattrapage : donne l'accès à tous les inscrits des sessions liées à une formation. */
export function syncCourseEnrollments(courseId: ID): number {
  const s = crm();
  const course = findById("courses", courseId);
  if (!course) return 0;
  const apps = s.applications.filter((a) => a.status === "inscrite" && course.eventIds.includes(a.eventId));
  let created = 0;
  for (const app of apps) {
    const ev = findById("events", app.eventId);
    const r = enrollInCourse({ courseId, contactId: app.contactId, source: "session", persona: app.persona, eventId: app.eventId, applicationId: app.id, accessFrom: ev?.endAt });
    if (r?.created) created++;
  }
  return created;
}

/** Désistement : les accès obtenus par cette candidature sont suspendus. */
export function suspendApplicationEnrollments(applicationId: ID) {
  const s = crm();
  for (const e of s.enrollments.filter((x) => x.applicationId === applicationId && x.source === "session" && x.status === "active")) {
    s.update("enrollments", e.id, { status: "suspendue" }, { log: "Accès suspendu (désistement)", kind: "statut" });
  }
}

/** Cohorte école / entreprise : accès de chaque membre à chaque formation, jusqu'à la fin de la cohorte. */
export function enrollCohort(cohortId: ID): number {
  const s = crm();
  const cohort = findById("cohorts", cohortId);
  if (!cohort) return 0;
  let created = 0;
  for (const courseId of cohort.courseIds) {
    for (const contactId of cohort.contactIds) {
      const r = enrollInCourse({ courseId, contactId, source: "cohorte", cohortId: cohort.id, eventId: cohort.eventId, expiresAt: cohort.endsAt, accessFrom: cohort.startsAt });
      if (r?.created) created++;
    }
  }
  if (created) s.log({ kind: "systeme", entity: "cohorts", entityId: cohort.id, actorId: s.sessionUserId, summary: `${created} accès ouverts pour la cohorte « ${cohort.name} »` });
  return created;
}

/** Correction d'un livrable par un formateur. */
export function reviewAssignment(id: ID, review: { status: AssignmentStatus; feedback: string; grade?: number }) {
  const s = crm();
  const a = findById("assignments", id);
  if (!a) return;
  s.update(
    "assignments",
    id,
    { status: review.status, feedback: review.feedback, grade: review.grade, reviewerId: s.sessionUserId, reviewedAt: iso(nowMs()) },
    { log: review.status === "valide" ? "Livrable validé" : "Livrable à reprendre", kind: "statut" },
  );
}

/** Certificat de réalisation (FOAD) émis pour une inscription. */
export function issueCertificate(enrollmentId: ID) {
  const s = crm();
  const e = findById("enrollments", enrollmentId);
  if (!e) return;
  s.update("enrollments", e.id, { certificateIssuedAt: iso(nowMs()) }, { log: "Certificat de réalisation émis", kind: "document" });
}

/* ───────────────────────────── Studio : circuit de relecture ───────────────────────────── */

/** Envoi en relecture (brouillon → relecture), avec le relecteur désigné. */
export function sendCourseToReview(courseId: ID, reviewerId: ID) {
  const s = crm();
  const c = findById("courses", courseId);
  if (!c) return;
  const reviewer = findById("users", reviewerId);
  s.update("courses", c.id, { status: "relecture", reviewerId, reviewRequestedAt: iso(nowMs()), validatedAt: undefined, validatedBy: undefined }, { log: `Envoyée en relecture${reviewer ? ` à ${reviewer.name}` : ""}`, kind: "statut" });
}

/** Le relecteur renvoie la formation à l'auteur (relecture → brouillon) ; les commentaires restent ouverts. */
export function requestCourseChanges(courseId: ID) {
  const s = crm();
  const c = findById("courses", courseId);
  if (!c) return;
  const open = s.courseComments.filter((x) => x.courseId === courseId && !x.resolvedAt).length;
  s.update("courses", c.id, { status: "brouillon" }, { log: `Corrections demandées (${open} commentaire${open > 1 ? "s" : ""} ouvert${open > 1 ? "s" : ""})`, kind: "statut" });
}

/** Contenu approuvé par le relecteur (relecture → validée). */
export function validateCourse(courseId: ID) {
  const s = crm();
  const c = findById("courses", courseId);
  if (!c) return;
  s.update("courses", c.id, { status: "validee", validatedAt: iso(nowMs()), validatedBy: s.sessionUserId ?? undefined }, { log: "Contenu validé en relecture", kind: "statut" });
}

/** Publication (validée → publiée) : visible des apprenants ; au catalogue si demandé et payante. */
export function publishCourse(courseId: ID) {
  const s = crm();
  const c = findById("courses", courseId);
  if (!c) return;
  s.update("courses", c.id, { status: "publiee", publishedAt: c.publishedAt ?? iso(nowMs()) }, { log: "Formation publiée", kind: "statut" });
}

/** Retour en brouillon (retirée des apprenants et du catalogue) ou archivage. */
export function unpublishCourse(courseId: ID, to: "brouillon" | "archivee") {
  const s = crm();
  const c = findById("courses", courseId);
  if (!c) return;
  s.update("courses", c.id, { status: to, inCatalog: false }, { log: to === "archivee" ? "Formation archivée" : "Formation dépubliée (retour en brouillon)", kind: "statut" });
}

/** Commentaire de relecture (sur la formation, une leçon ou un bloc). */
export function addCourseComment(input: { courseId: ID; lessonId?: ID; blockId?: ID; body: string }) {
  const s = crm();
  const body = input.body.trim();
  if (!body) return;
  s.create("courseComments", { courseId: input.courseId, lessonId: input.lessonId, blockId: input.blockId, authorId: s.sessionUserId ?? undefined, body }, { log: false });
}

export function setCommentResolved(commentId: ID, resolved: boolean) {
  const s = crm();
  s.update("courseComments", commentId, resolved ? { resolvedAt: iso(nowMs()), resolvedBy: s.sessionUserId ?? undefined } : { resolvedAt: undefined, resolvedBy: undefined }, { log: false });
}
