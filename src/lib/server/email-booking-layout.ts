/**
 * Mise en page de l'email de préparation d'un entretien (modèle `tpl_booking_preparation`).
 *
 * Le contenu reste celui du modèle (modifiable dans Emails → Modèles) : on y relit le prénom,
 * la date, l'heure, le lien de la visio et le lien du kit pour les placer dans une mise en
 * page à la charte StartupWeek. Si le modèle a été réécrit au point qu'on n'y retrouve plus ces
 * éléments, la fonction renvoie null et l'envoi garde le rendu texte habituel (`renderEmail`).
 *
 * Compatibilité (Gmail, Outlook, Apple Mail) : tableaux, styles en ligne, fonds en `bgcolor` +
 * `background-color` (pas de dégradé : Gmail ignore toute la déclaration), polices de secours.
 */
export const BOOKING_TEMPLATE_ID = "tpl_booking_preparation";

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);

const C = { navy: "#0d1a25", mint: "#86e8d4", teal: "#3f9f93", tealText: "#2f8277", ink: "#0d1a25", body: "#314659", muted: "#46596a", soft: "#8aa0af", line: "#d9e4e6", page: "#e9eef0" };

export interface BookingFacts {
  firstName: string;
  date: string;
  time: string;
  meetUrl?: string;
  kitUrl: string;
}

const httpsUrl = (s: string | undefined) => (s && /^https:\/\/[^\s"'<>]+$/.test(s) ? s : undefined);

/** Relit les éléments clés dans le sujet et le corps du modèle rempli. */
export function parseBookingFacts(subject: string, body: string): BookingFacts | null {
  const firstName = /^\s*Bonjour\s+([^,\n]+),/.exec(body)?.[1]?.trim();
  const when = /du\s+(.+?)\s+à\s+(\d{1,2}[:h]\d{2})/.exec(subject);
  const kitUrl = httpsUrl(/Accéder au kit\s*:\s*(\S+)/.exec(body)?.[1]);
  if (!firstName || !when || !kitUrl) return null;
  return { firstName, date: when[1], time: when[2], meetUrl: httpsUrl(/Lien de la visio\s*:\s*(\S+)/.exec(body)?.[1]), kitUrl };
}

const SOCIAL = [
  ["LinkedIn", "https://www.linkedin.com/showcase/startupweek-tech"],
  ["Instagram", "https://www.instagram.com/startupweektech/"],
  ["Facebook", "https://www.facebook.com/startupweektech/"],
] as const;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function renderBookingHtml(f: BookingFacts, baseUrl: string): string {
  const logo = `${baseUrl.replace(/\/+$/, "")}/logo-sw-email.png`;
  const meetLabel = f.meetUrl?.replace(/^https:\/\//, "");
  // Boutons en <a> en ligne (et non en cellules côte à côte) : sur mobile ils passent à la ligne au lieu de déborder.
  const visioButton = f.meetUrl
    ? `<a href="${esc(f.meetUrl)}" style="display:inline-block;margin:0 10px 10px 0;padding:16px 24px;border-radius:12px;background-color:${C.mint};font-size:15px;font-weight:700;color:${C.navy};text-decoration:none;white-space:nowrap;">Rejoindre la visio&nbsp;&nbsp;→</a>`
    : "";
  const directLink = f.meetUrl ? `<p style="margin:16px 0 0;font-size:12px;color:${C.soft};">Lien direct : <a href="${esc(f.meetUrl)}" style="color:${C.soft};text-decoration:none;">${esc(meetLabel ?? "")}</a></p>` : "";
  const step = (n: string, title: string, note: string, last = false) =>
    `<tr><td style="padding:14px 0;border-top:1px solid ${C.line};${last ? `border-bottom:1px solid ${C.line};` : ""}"><span style="font-size:13px;font-weight:700;color:${C.tealText};">${n}</span>&nbsp;&nbsp;<strong style="color:${C.ink};">${title}</strong> <span style="color:${C.muted};">· ${note}</span></td></tr>`;
  const social = SOCIAL.map(([label, url]) => `<a href="${url}" style="color:${C.soft};text-decoration:none;">${label}</a>`).join(" &nbsp;·&nbsp; ");

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body bgcolor="${C.page}" style="margin:0;padding:0;background-color:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Votre échange de 30 minutes est réservé : lien de la visio et Digital Starter Kit à l'intérieur.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.page}" style="background-color:${C.page};"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <tr><td bgcolor="${C.teal}" height="4" style="background-color:${C.teal};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>
  <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:26px 36px 40px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td bgcolor="${C.navy}" style="vertical-align:middle;background-color:${C.navy};"><img src="${esc(logo)}" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0;"><span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:18px;font-weight:700;letter-spacing:.2px;color:#ffffff;">STARTUPWEEK</span></td>
    </tr></table>
    <p style="margin:44px 0 16px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.mint};"><span style="white-space:nowrap;">ÉCHANGE DE 30 MINUTES</span> <span style="white-space:nowrap;">&nbsp;·&nbsp; EN VISIO</span></p>
    <h1 style="margin:0;font-size:40px;line-height:1.1;font-weight:700;letter-spacing:-1px;color:#ffffff;">Votre échange<br><span style="color:${C.mint};">est réservé.</span></h1>
    <p style="margin:22px 0 0;font-size:16px;line-height:1.65;color:#d5dee5;">Bonjour ${esc(f.firstName)}, rendez-vous <strong style="color:#ffffff;">${esc(f.date)} à ${esc(f.time)}</strong> (heure de Paris) avec Aurélien. Une idée cadrée ou juste une intuition : on fera le point ensemble sur la suite à donner.</p>
    <div style="margin:30px 0 0;">
      ${visioButton}<a href="${esc(f.kitUrl)}" style="display:inline-block;margin:0 0 10px;padding:15px 20px;border:1px solid #5d7585;border-radius:12px;background-color:${C.navy};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;white-space:nowrap;">Voir le kit</a>
    </div>
    ${directLink}
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:34px 36px 8px;color:${C.body};font-size:15px;line-height:1.6;">
    <p style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.tealText};">AVANT LE RENDEZ-VOUS</p>
    <h2 style="margin:0 0 12px;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-.5px;color:${C.ink};">Arrivez avec les bonnes questions.</h2>
    <p style="margin:0 0 20px;">Parcourez notre <strong style="color:${C.ink};">Digital Starter Kit</strong> : les bases du MVP, du produit digital et de l'IA, expliquées sans jargon.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
      ${step("01", "Lisez le kit", "6 modules, 5 prompts")}
      ${step("02", "Remplissez la fiche projet", "page 23, 7 zones")}
      ${step("03", "Notez vos questions", "chaque case vide en est une", true)}
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 26px;"><tr><td bgcolor="${C.navy}" style="background-color:${C.navy};border-radius:12px;"><a href="${esc(f.kitUrl)}" style="display:inline-block;padding:14px 22px;font-size:15px;font-weight:700;color:${C.mint};text-decoration:none;white-space:nowrap;">Accéder au Digital Starter Kit&nbsp;&nbsp;→</a></td></tr></table>
    <p style="margin:0 0 22px;font-size:13px;color:${C.muted};">Le créneau ne vous convient plus ? Répondez simplement à cet email.</p>
    <p style="margin:0 0 30px;color:${C.ink};">À très bientôt,<br><strong>L'équipe StartupWeek</strong></p>
  </td></tr>
  <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:22px 36px;text-align:center;font-size:12px;line-height:1.7;color:${C.soft};">
    <p style="margin:0 0 8px;color:#ffffff;font-weight:700;">StartupWeek — l'accélérateur pour transformer votre idée en startup viable</p>
    <p style="margin:0;"><a href="https://www.startupweek.tech" style="color:${C.mint};text-decoration:none;">startupweek.tech</a> &nbsp;·&nbsp; ${social}</p>
  </td></tr>
</table></td></tr></table></body></html>`;
}

/** HTML de l'email de préparation, ou null si le modèle ne contient plus les éléments attendus. */
export function renderBookingEmail(subject: string, body: string, baseUrl: string): string | null {
  const facts = parseBookingFacts(subject, body);
  if (!facts) return null;
  return renderBookingHtml({ ...facts, date: capitalize(facts.date) }, baseUrl);
}
