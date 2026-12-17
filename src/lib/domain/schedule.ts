/**
 * Règles d'échéancier des paiements d'une candidature (fonctions pures, partagées par le domaine et les documents).
 *
 * Stagiaire qui finance lui-même (art. L.6353-5/6 du Code du travail) :
 *  - rien n'est exigible avant la fin du délai de rétractation (14 jours pour un contrat conclu à distance,
 *    à compter du lendemain de la signature → exigible au plus tôt le 15e jour) ;
 *  - le 1er règlement est plafonné à 30 % ; le solde est échelonné au fur et à mesure de la formation.
 */
import type { Application, EventSession } from "./types";

const DAY = 86_400_000;

/** Durée de rétractation retenue par prudence (contrat signé en ligne). */
export const WITHDRAWAL_DAYS = 14;

/** Échéance par défaut du 1er règlement (ms). Particulier : fin du délai de rétractation ; sinon J+7. */
export function defaultDepositDueMs(app: Pick<Application, "funding" | "agreementSignedAt">, nowMs: number): number {
  if (app.funding !== "personnel") return nowMs + 7 * DAY;
  const from = app.agreementSignedAt ? Date.parse(app.agreementSignedAt) : nowMs;
  return from + (WITHDRAWAL_DAYS + 1) * DAY;
}

/**
 * Échéance par défaut du solde (ms) : J-N avant la session (convention entreprise), ou milieu de session pour un
 * particulier (solde échelonné pendant la formation). Jamais avant le lendemain de `notBeforeMs`.
 */
export function defaultBalanceDueMs(
  ev: Pick<EventSession, "startAt" | "endAt">,
  opts: { personal: boolean; balanceDaysBefore: number; notBeforeMs?: number },
): number {
  const start = Date.parse(ev.startAt);
  const end = Date.parse(ev.endAt);
  const base = opts.personal ? Math.round((start + end) / 2) : start - opts.balanceDaysBefore * DAY;
  return Math.max(base, opts.notBeforeMs !== undefined ? opts.notBeforeMs + DAY : 0);
}
