/**
 * Réservations d'entretien venues de l'agenda Google « Startup Week » — serveur uniquement.
 *
 * Un workflow n8n surveille l'agenda (créneaux pris via la page de réservation Fillout) et appelle
 * POST /api/bookings/calendar pour chaque événement créé, déplacé ou annulé. Pour une nouvelle
 * réservation confirmée :
 *   1. le contact est retrouvé par email (créé s'il est inconnu) ;
 *   2. sa candidature ouverte passe en « entretien » (jamais de régression d'un statut plus avancé),
 *      l'horaire est gardé dans `interview_at` ;
 *   3. l'email de préparation (lien visio + Digital Starter Kit) est mis en file : la base déclenche
 *      l'envoi (pg_net → /api/emails/dispatch), tracé dans la timeline du contact.
 *   4. un rappel court est mis en file pour partir 2 h avant la visio (jamais si la réservation est faite
 *      moins de 5 h avant, pour ne pas doubler l'email de préparation) ; un déplacement le reprogramme, une annulation l'annule.
 * `crm.calendar_bookings` garantit l'idempotence : un événement n'est traité qu'une fois ; un
 * déplacement ou une annulation met à jour la ligne et la candidature, sans nouvel email.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { fillEmailTemplate, unfilledVariables } from "@/lib/email-template";
import type { Application, ApplicationStatus, Contact, EntityRef } from "@/lib/domain/types";
import { normalizeEmail, upsertContact } from "./intake";
import type { CrmAdminClient } from "./supabase-admin";
import { BOOKING_TEMPLATE_ID } from "./email-booking-layout";

type Row = Record<string, unknown>;

/** Modèle modifiable dans Emails → Modèles (créé par la migration `calendar_bookings`). */
export const DIGITAL_STARTER_KIT_URL = "https://www.startupweek.tech/digital-starter-kit";
const BOOKING_TIMEZONE = "Europe/Paris";

/** Rappel de visio : modèle modifiable dans Emails → Modèles (créé par la migration `booking_reminder`). */
export const REMINDER_TEMPLATE_ID = "tpl_booking_reminder";
/** Le rappel part 2 h avant le début du rendez-vous. */
export const REMINDER_LEAD_MS = 2 * 60 * 60 * 1000;
/** Pas de rappel si la réservation est faite moins de 5 h avant : l'email de préparation vient de partir. */
export const REMINDER_MIN_NOTICE_MS = 5 * 60 * 60 * 1000;

const FALLBACK_REMINDER = {
  subject: "Rappel : votre échange StartupWeek à {{heure_rdv}}",
  body: "Bonjour {{prenom}},\n\nPetit rappel : votre échange de 30 minutes avec Aurélien a lieu aujourd'hui à {{heure_rdv}} (heure de Paris).\n\nRejoindre la visio : {{lien_visio}}\n\nSi vous ne pouvez plus venir, répondez simplement à cet email.\n\nÀ tout à l'heure,\nL'équipe StartupWeek",
};

/** Texte de secours si le modèle a été supprimé de la base. */
const FALLBACK_TEMPLATE = {
  subject: "Votre échange StartupWeek du {{date_rdv}} à {{heure_rdv}}",
  body: "Bonjour {{prenom}},\n\nVotre échange de 30 minutes avec Aurélien est bien réservé : {{date_rdv}} à {{heure_rdv}} (heure de Paris).\n\nLien de la visio : {{lien_visio}}\n\nPour que ce temps nous serve au maximum, parcourez avant l'échange notre Digital Starter Kit : les bases du MVP, du produit digital et de l'IA, pour arriver avec les bonnes questions.\n\nAccéder au kit : {{lien_kit}}\n\nSi le créneau ne vous convient plus, répondez simplement à cet email.\n\nÀ très bientôt,\nL'équipe StartupWeek",
};

export const calendarBookingSchema = z
  .object({
    /** Identifiant de l'événement Google Agenda (clé d'idempotence). */
    eventId: z.string().trim().min(1).max(256),
    status: z.enum(["confirmed", "tentative", "cancelled"]).default("confirmed"),
    start: z.iso.datetime({ offset: true }).optional(),
    end: z.iso.datetime({ offset: true }).optional(),
    /** Email de l'invité (le prospect), pas celui de l'organisateur. */
    attendeeEmail: z.email().max(254).optional(),
    attendeeName: z.string().trim().max(200).optional(),
    meetUrl: z.url().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    // Google n'envoie parfois que l'identifiant pour un événement annulé : seul `eventId` est alors requis.
    if (v.status === "cancelled") return;
    if (!v.start) ctx.addIssue({ code: "custom", path: ["start"], message: "start est requis hors annulation" });
    if (!v.attendeeEmail) ctx.addIssue({ code: "custom", path: ["attendeeEmail"], message: "attendeeEmail est requis hors annulation" });
  });
export type CalendarBooking = z.infer<typeof calendarBookingSchema>;

export type BookingOutcome = "created" | "rescheduled" | "cancelled" | "duplicate" | "ignored";

export interface BookingResult {
  outcome: BookingOutcome;
  /** Candidature retrouvée pour cet email (sinon : contact seul, à qualifier à la main). */
  matched: boolean;
  contactId?: string;
  applicationId?: string;
  emailId?: string;
  /** Statut de la candidature après traitement. */
  applicationStatus?: ApplicationStatus;
}

export class BookingError extends Error {
  readonly step: string;
  constructor(step: string, cause: { message: string }) {
    super(`[booking:${step}] ${cause.message}`);
    this.name = "BookingError";
    this.step = step;
  }
}

function fail(step: string, error: { message: string; code?: string } | null): asserts error is null {
  if (error) throw new BookingError(step, error);
}

const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "")}`;
const isUniqueViolation = (error: { code?: string } | null) => error?.code === "23505";

/** Statuts d'une candidature que l'agenda peut faire avancer (le tunnel, jamais une décision). */
const BOOKABLE_STATUSES: readonly ApplicationStatus[] = ["nouvelle", "qualifiee", "entretien"];

export function formatBookingDate(startIso: string): { date: string; time: string } {
  const start = new Date(startIso);
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: BOOKING_TIMEZONE, weekday: "long", day: "numeric", month: "long" }).format(start);
  const time = new Intl.DateTimeFormat("fr-FR", { timeZone: BOOKING_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
  return { date, time };
}

/** « Jean Dupont » → prénom « Jean » ; une adresse ou un pseudo seul est gardé tel quel. */
function splitName(name: string | undefined): { firstName: string; lastName: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: "", lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

async function logActivity(db: CrmAdminClient, kind: "statut" | "systeme", ref: EntityRef, summary: string, meta: Row) {
  const { error } = await db.from("activities").insert({ kind, entity: ref.entity, entity_id: ref.id, summary, meta });
  if (error) console.error(`[booking] journal d'activité non écrit : ${error.message}`);
}

/** Candidature ouverte la plus récente du contact (statuts du tunnel uniquement). */
async function findOpenApplication(db: CrmAdminClient, contactId: string): Promise<Application | undefined> {
  const { data, error } = await db
    .from("applications")
    .select("id, status")
    .eq("contact_id", contactId)
    .in("status", [...BOOKABLE_STATUSES])
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  fail("application.select", error);
  return data ? ({ id: (data as Row).id as string, status: (data as Row).status as ApplicationStatus } as Application) : undefined;
}

/** Passe la candidature en « entretien » (sans jamais régresser) et enregistre l'horaire. */
async function advanceApplication(db: CrmAdminClient, app: Application, startIso: string, eventId: string): Promise<ApplicationStatus> {
  const patch: Row = { interview_at: startIso, lead_stage: "booking", updated_at: new Date().toISOString() };
  const advance = app.status === "nouvelle" || app.status === "qualifiee";
  if (advance) patch.status = "entretien";
  const { error } = await db.from("applications").update(patch).eq("id", app.id);
  fail("application.update", error);
  if (advance) {
    await logActivity(db, "statut", { entity: "applications", id: app.id }, "Statut : entretien (créneau réservé via l'agenda)", { eventId, from: app.status, to: "entretien", interviewAt: startIso });
  }
  return advance ? "entretien" : app.status;
}

interface QueuedEmail {
  templateId: string;
  fallback: { subject: string; body: string };
  scheduledAt: string;
}

/** Remplit un modèle (ou son texte de secours) et met l'email en file d'envoi. */
async function queueBookingEmail(
  db: CrmAdminClient,
  target: { id: string; email: string; firstName: string },
  booking: { start: string; attendeeName?: string; meetUrl?: string },
  email: QueuedEmail,
): Promise<string> {
  const { data: tplRow } = await db.from("email_templates").select("subject, body").eq("id", email.templateId).maybeSingle();
  const tpl = tplRow ? { subject: String((tplRow as Row).subject ?? ""), body: String((tplRow as Row).body ?? "") } : email.fallback;
  const { date, time } = formatBookingDate(booking.start);
  const vars = {
    prenom: target.firstName || splitName(booking.attendeeName).firstName,
    date_rdv: date,
    heure_rdv: time,
    lien_visio: booking.meetUrl ?? "", // ligne « Lien de la visio : » retirée si vide
    lien_kit: DIGITAL_STARTER_KIT_URL,
  };
  const subject = fillEmailTemplate(tpl.subject, vars).replace(/\s+/g, " ").trim();
  const body = fillEmailTemplate(tpl.body, vars);
  const unfilled = unfilledVariables(subject, body);
  if (unfilled.length) throw new BookingError("email.template", { message: `variables non remplies : ${unfilled.join(", ")}` });

  const id = newId("mail");
  const { error } = await db.from("email_messages").insert({
    id,
    to: target.email,
    subject,
    body,
    template_id: tplRow ? email.templateId : null,
    status: "programme",
    scheduled_at: email.scheduledAt,
    related: { entity: "contacts", id: target.id } satisfies EntityRef,
  });
  fail("email.insert", error);
  return id;
}

/** Construit l'email de préparation et le met en file d'envoi. */
function queuePreparationEmail(db: CrmAdminClient, contact: Contact, booking: CalendarBooking & { start: string }): Promise<string> {
  return queueBookingEmail(db, { id: contact.id, email: contact.email, firstName: contact.firstName }, booking, {
    templateId: BOOKING_TEMPLATE_ID,
    fallback: FALLBACK_TEMPLATE,
    scheduledAt: new Date().toISOString(),
  });
}

/** Heure d'envoi du rappel (début − 2 h), ou undefined si elle est passée ou si le rendez-vous est à moins de 5 h. */
export function reminderSendAt(startIso: string, nowMs = Date.now()): string | undefined {
  const start = new Date(startIso).getTime();
  const at = start - REMINDER_LEAD_MS;
  return Number.isFinite(start) && start - nowMs >= REMINDER_MIN_NOTICE_MS && at > nowMs ? new Date(at).toISOString() : undefined;
}

/** Met le rappel en file. Un échec ne doit jamais bloquer la réservation : on journalise et on continue. */
async function queueReminder(
  db: CrmAdminClient,
  target: { id: string; email: string; firstName: string },
  booking: { start: string; attendeeName?: string; meetUrl?: string },
): Promise<string | undefined> {
  const scheduledAt = reminderSendAt(booking.start);
  if (!scheduledAt) return undefined;
  try {
    return await queueBookingEmail(db, target, booking, { templateId: REMINDER_TEMPLATE_ID, fallback: FALLBACK_REMINDER, scheduledAt });
  } catch (e) {
    console.error(`[booking] rappel non mis en file : ${(e as Error).message}`);
    return undefined;
  }
}

/** Annule un rappel encore en attente (jamais un rappel déjà parti). */
async function cancelReminder(db: CrmAdminClient, reminderId: string | undefined) {
  if (!reminderId) return;
  const { error } = await db
    .from("email_messages")
    .update({ status: "brouillon", error: "Rappel annulé (événement déplacé ou supprimé dans l'agenda)" })
    .eq("id", reminderId)
    .eq("status", "programme");
  if (error) console.error(`[booking] rappel non annulé (${reminderId}) : ${error.message}`);
}

/** Traite un événement de l'agenda (création, déplacement, annulation). */
export async function handleCalendarBooking(db: CrmAdminClient, input: CalendarBooking): Promise<BookingResult> {
  const cancelled = input.status === "cancelled";
  const start = input.start ?? "";
  const email = input.attendeeEmail ? normalizeEmail(input.attendeeEmail) : "";
  if (!cancelled && (!start || !email)) throw new BookingError("input", { message: "start et attendeeEmail sont requis hors annulation" });

  const { data: existingRow, error: selErr } = await db.from("calendar_bookings").select("*").eq("event_id", input.eventId).maybeSingle();
  fail("booking.select", selErr);
  const existing = (existingRow as Row | null) ?? null;

  // ── Événement déjà connu : déplacement, annulation ou simple doublon ──
  if (existing) {
    const contactId = (existing.contact_id as string | null) ?? undefined;
    const applicationId = (existing.application_id as string | null) ?? undefined;
    const base = { matched: existing.matched === true, contactId, applicationId, emailId: (existing.email_id as string | null) ?? undefined };
    const wasCancelled = existing.status === "annule";
    const sameStart = new Date(String(existing.starts_at)).getTime() === new Date(start).getTime();

    if (cancelled) {
      if (wasCancelled) return { outcome: "duplicate", ...base };
      const { error } = await db.from("calendar_bookings").update({ status: "annule", updated_at: new Date().toISOString() }).eq("event_id", input.eventId);
      fail("booking.cancel", error);
      await cancelReminder(db, (existing.reminder_email_id as string | null) ?? undefined);
      if (contactId) await logActivity(db, "systeme", { entity: "contacts", id: contactId }, "Entretien annulé (agenda)", { eventId: input.eventId, startedAt: existing.starts_at });
      return { outcome: "cancelled", ...base };
    }
    if (sameStart && !wasCancelled) return { outcome: "duplicate", ...base };

    const { error } = await db
      .from("calendar_bookings")
      .update({ status: "confirme", starts_at: start, ends_at: input.end ?? null, meet_url: input.meetUrl ?? null, updated_at: new Date().toISOString() })
      .eq("event_id", input.eventId);
    fail("booking.reschedule", error);
    // Le rappel est reprogrammé : l'ancien est annulé, un nouveau est mis en file s'il reste plus de 2 h.
    await cancelReminder(db, (existing.reminder_email_id as string | null) ?? undefined);
    let reminderId: string | undefined;
    if (contactId) {
      const { data: contactRow } = await db.from("contacts").select("email, first_name").eq("id", contactId).maybeSingle();
      const c = contactRow as Row | null;
      reminderId = await queueReminder(
        db,
        { id: contactId, email: String(c?.email ?? existing.email ?? ""), firstName: String(c?.first_name ?? "") },
        { start, meetUrl: input.meetUrl ?? ((existing.meet_url as string | null) ?? undefined) },
      );
    }
    const { error: remErr } = await db.from("calendar_bookings").update({ reminder_email_id: reminderId ?? null }).eq("event_id", input.eventId);
    if (remErr) console.error(`[booking] lien du rappel non enregistré (${input.eventId}) : ${remErr.message}`);
    if (applicationId) {
      const { error: appErr } = await db.from("applications").update({ interview_at: start, updated_at: new Date().toISOString() }).eq("id", applicationId);
      fail("application.reschedule", appErr);
    }
    if (contactId) {
      const { date, time } = formatBookingDate(start);
      await logActivity(db, "systeme", { entity: "contacts", id: contactId }, `Entretien déplacé au ${date} à ${time} (agenda)`, { eventId: input.eventId, startedAt: start });
    }
    return { outcome: "rescheduled", ...base };
  }

  // Événement inconnu déjà annulé : rien à faire.
  if (cancelled) return { outcome: "ignored", matched: false };

  // Événement inconnu dont l'horaire est passé (ex. ancien rendez-vous modifié après la mise en service) :
  // aucun email de préparation à envoyer, aucune candidature à faire avancer.
  if (new Date(start).getTime() < Date.now()) return { outcome: "ignored", matched: false };

  // ── Nouvelle réservation : on réserve d'abord la ligne d'idempotence (deux appels simultanés) ──
  const { error: claimErr } = await db.from("calendar_bookings").insert({
    event_id: input.eventId,
    email,
    starts_at: start,
    ends_at: input.end ?? null,
    status: "confirme",
    meet_url: input.meetUrl ?? null,
  });
  if (isUniqueViolation(claimErr)) return { outcome: "duplicate", matched: false };
  fail("booking.claim", claimErr);

  try {
    const { firstName, lastName } = splitName(input.attendeeName);
    const { contact } = await upsertContact(
      db,
      {
        email,
        firstName,
        lastName,
        lifecycle: "prospect",
        source: "autre",
        tags: ["agenda"],
        consent: { gdpr: false, marketing: false, source: "réservation agenda" },
      },
      undefined,
    );

    const app = await findOpenApplication(db, contact.id);
    const applicationStatus = app ? await advanceApplication(db, app, start, input.eventId) : undefined;

    const emailId = await queuePreparationEmail(db, contact, { ...input, start });
    const reminderId = await queueReminder(db, { id: contact.id, email: contact.email, firstName: contact.firstName }, { ...input, start });

    const { date, time } = formatBookingDate(start);
    await logActivity(
      db,
      "systeme",
      { entity: "contacts", id: contact.id },
      app ? `Entretien réservé le ${date} à ${time} (agenda) — email de préparation en file` : `Entretien réservé le ${date} à ${time} (agenda) — aucune candidature ouverte pour cet email, à qualifier`,
      { eventId: input.eventId, startedAt: start, matched: Boolean(app) },
    );

    // L'email est déjà en file : un échec ici ne doit ni libérer la réservation (double envoi au
    // réessai) ni faire échouer l'appel — on journalise seulement.
    const { error: linkErr } = await db
      .from("calendar_bookings")
      .update({ contact_id: contact.id, application_id: app?.id ?? null, email_id: emailId, reminder_email_id: reminderId ?? null, matched: Boolean(app), updated_at: new Date().toISOString() })
      .eq("event_id", input.eventId);
    if (linkErr) console.error(`[booking] liens de la réservation non enregistrés (${input.eventId}) : ${linkErr.message}`);

    return { outcome: "created", matched: Boolean(app), contactId: contact.id, applicationId: app?.id, emailId, applicationStatus };
  } catch (e) {
    // Échec avant la mise en file de l'email : on libère la réservation pour que n8n puisse réessayer.
    await db.from("calendar_bookings").delete().eq("event_id", input.eventId);
    throw e;
  }
}
