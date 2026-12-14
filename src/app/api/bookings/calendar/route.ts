/**
 * POST /api/bookings/calendar — réservation d'entretien venue de l'agenda Google « Startup Week ».
 *
 * Appelée par le workflow n8n qui surveille l'agenda (créneaux pris via Fillout) : passe la
 * candidature en « entretien » et met en file l'email de préparation (lien visio + Digital
 * Starter Kit). Idempotente par `eventId` ; un déplacement ou une annulation met à jour sans renvoi.
 * Sécurité : `Authorization: Bearer <BOOKING_WEBHOOK_SECRET>`.
 * Codes : 400 corps invalide, 401 secret, 413 corps trop gros, 500 erreur serveur, 503 non configuré.
 */
import { getSupabaseAdmin } from "@/lib/server/supabase-admin";
import { MAX_INTAKE_BODY_BYTES, readBodyWithLimit, verifyBearer } from "@/lib/server/security";
import { calendarBookingSchema, handleCalendarBooking } from "@/lib/server/booking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.BOOKING_WEBHOOK_SECRET;
  if (!secret) return Response.json({ ok: false, error: "BOOKING_WEBHOOK_SECRET_REQUIRED" }, { status: 503, headers: noStore });
  if (!verifyBearer(request.headers.get("authorization"), secret)) {
    return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: noStore });
  }
  const db = getSupabaseAdmin();
  if (!db) return Response.json({ ok: false, error: "SUPABASE_NOT_CONFIGURED" }, { status: 503, headers: noStore });

  const body = await readBodyWithLimit(request, MAX_INTAKE_BODY_BYTES);
  if (!body.ok) {
    return body.reason === "too_large"
      ? Response.json({ ok: false, error: "PAYLOAD_TOO_LARGE" }, { status: 413, headers: noStore })
      : Response.json({ ok: false, error: "UNREADABLE_BODY" }, { status: 400, headers: noStore });
  }

  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    return Response.json({ ok: false, error: "INVALID_JSON" }, { status: 400, headers: noStore });
  }
  const parsed = calendarBookingSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "VALIDATION", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400, headers: noStore });
  }

  try {
    const result = await handleCalendarBooking(db, parsed.data);
    return Response.json({ ok: true, ...result }, { headers: noStore });
  } catch (e) {
    console.error("[bookings/calendar]", e);
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: noStore });
  }
}
