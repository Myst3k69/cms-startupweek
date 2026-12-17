import { getSupabaseAdmin } from "@/lib/server/supabase-admin";
import { fromRow, pick } from "@/lib/server/rows";
import type { ConventionData } from "@/features/documents/components/ConventionDoc";
import type { Application, Contact, EventSession, Organization, Settings, User } from "@/lib/domain/types";

type Row = Record<string, unknown>;

const CONTACT_KEYS = ["id", "firstName", "lastName", "email", "phone", "city", "country"] as const;
const ORG_KEYS = ["id", "name", "address", "city", "country", "siret", "vatNumber", "billingEmail"] as const;
const EVENT_KEYS = ["id", "name", "code", "startAt", "endAt", "mode", "city", "isTraining", "durationHours"] as const;
// Convention : uniquement ce qui est imprimé sur le document (ni budget, ni logistique interne).
const CONVENTION_CONTACT_KEYS = [...CONTACT_KEYS, "jobTitle", "orgId"] as const;
const CONVENTION_EVENT_KEYS = [
  ...EVENT_KEYS,
  "kind",
  "format",
  "region",
  "venue",
  "registrationDeadline",
  "capacity",
  "minCapacity",
  "priceCents",
  "description",
  "highlights",
  "objectives",
  "prerequisites",
  "evaluationMethods",
  "accessibility",
  "program",
  "orgId",
] as const;
const CONVENTION_APPLICATION_KEYS = ["id", "number", "eventId", "contactId", "status", "funding", "funderName", "amountDueCents", "depositPercent", "depositDueAt", "balanceDueAt", "agreementSignedAt"] as const;
const CONVENTION_USER_KEYS = ["id", "name", "email", "role", "title", "active"] as const;



async function one<T>(table: string, id: string | undefined): Promise<T | undefined> {
  const db = getSupabaseAdmin();
  if (!db || !id) return undefined;
  const { data } = await db.from(table).select("*").eq("id", id).maybeSingle();
  return data ? fromRow<T>(data as Row) : undefined;
}

/** Longueur du code court des liens `/c/<code>` : début du jeton complet (16 caractères hexadécimaux, 64 bits). */
export const CONVENTION_CODE_LENGTH = 16;

/** Convention / contrat : servi seulement une fois envoyé au stagiaire depuis le back-office. */
export async function loadConvention(match: { token: string } | { code: string }): Promise<ConventionData | null> {
  const db = getSupabaseAdmin();
  if (!db) return null;
  let appRow: unknown;
  if ("token" in match) {
    if (!/^[a-f0-9]{64}$/.test(match.token)) return null;
    appRow = (await db.from("applications").select("*").eq("public_token", match.token).maybeSingle()).data;
  } else {
    if (!new RegExp(`^[a-f0-9]{${CONVENTION_CODE_LENGTH}}$`).test(match.code)) return null;
    const { data } = await db.from("applications").select("*").like("public_token", `${match.code}%`).limit(2);
    appRow = data && data.length === 1 ? data[0] : null; // préfixe ambigu : on ne sert rien
  }
  if (!appRow) return null;
  const app = fromRow<Application>(appRow as Row);
  if (!app.agreementSentAt) return null;
  const { data: settingsRow } = await db.from("settings").select("*").limit(1).maybeSingle();
  if (!settingsRow) return null;
  const settings = fromRow<Settings>(settingsRow as Row);
  const contact = await one<Contact>("contacts", app.contactId);
  const [org, ev, membersRes] = await Promise.all([
    one<Organization>("organizations", contact?.orgId),
    one<EventSession>("sessions", app.eventId),
    db.from("team_members").select("id, name, email, role, title, active"),
  ]);
  if (!ev) return null;
  const users = ((membersRes.data ?? []) as Row[])
    .map((r) => fromRow<User>(r))
    .filter((u) => u.role === "admin" || u.id === settings.disabilityLeadId)
    .map((u) => pick(u, CONVENTION_USER_KEYS) as User);
  return {
    app: pick(app, CONVENTION_APPLICATION_KEYS) as Application,
    contact: pick(contact, CONVENTION_CONTACT_KEYS) as Contact | undefined,
    org: pick(org, ORG_KEYS) as Organization | undefined,
    ev: pick(ev, CONVENTION_EVENT_KEYS) as EventSession,
    users,
    settings: pick(settings, ["legalName", "brand", "siret", "nda", "address", "email", "phone", "website", "iban", "vatExempt", "stripeConnected", "disabilityLeadId", "complaintAckHours", "depositPercent", "balanceDaysBefore"] as const) as Settings,
    now: Date.now(),
  };
}

