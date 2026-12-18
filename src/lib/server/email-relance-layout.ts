/**
 * Mise en page de la relance « créneau visio non réservé » (modèle `tpl_relance_creneau`).
 *
 * Envoyée aux candidats qui n'ont pas encore pris de créneau d'échange (Fillout). Même charte que les
 * emails de préparation d'entretien et de suivi : bandeau marine avec titre et bouton principal, trois
 * étapes numérotées, encart Digital Starter Kit, pied de page.
 *
 * Le contenu reste celui du modèle (modifiable dans Emails → Modèles) : on relit ses sept paragraphes et
 * ses trois liens (créneau, page /decouvrir, Digital Starter Kit). Si le modèle a été réécrit au point
 * qu'on n'y retrouve plus cette structure, la fonction renvoie null et l'envoi garde le rendu texte
 * habituel (`renderEmail`).
 *
 * Compatibilité (Gmail, Outlook, Apple Mail) : tableaux, styles en ligne, fonds en `bgcolor` +
 * `background-color` (pas de dégradé), polices de secours, boutons en blocs en ligne (retour à la ligne
 * propre sur mobile).
 */
export const RELANCE_TEMPLATE_ID = "tpl_relance_creneau";
/** Seconde relance (J+7) : même structure, texte plus court. */
export const RELANCE_J7_TEMPLATE_ID = "tpl_relance_creneau_j7";
/** Modèles de relance « créneau non réservé » (mise en page commune, contrôle avant envoi). */
export const RELANCE_TEMPLATE_IDS: readonly string[] = [RELANCE_TEMPLATE_ID, RELANCE_J7_TEMPLATE_ID];

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);

const C = { navy: "#0d1a25", mint: "#86e8d4", teal: "#3f9f93", tealText: "#2f8277", ink: "#0d1a25", body: "#314659", muted: "#46596a", soft: "#8aa0af", line: "#d9e4e6", page: "#e9eef0", tint: "#eef7f5" };

export interface RelanceFacts {
  firstName: string;
  intro: string;
  slotIntro: string;
  slotUrl: string;
  documentIntro: string;
  documentUrl: string;
  kitIntro: string;
  kitUrl: string;
  outro: string;
  signature: string[];
}

const httpsUrl = (s: string | undefined) => (s && /^https:\/\/[^\s"'<>]+$/.test(s) ? s : undefined);

/** Paragraphe dont la dernière ligne est un lien : { texte (lignes précédentes), url }. */
function withUrl(paragraph: string): { text: string; url: string } | null {
  const lines = paragraph.split("\n").map((l) => l.trim());
  const url = httpsUrl(lines.at(-1));
  if (!url || lines.length < 2) return null;
  return { text: lines.slice(0, -1).join(" "), url };
}

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

/** Relit la structure du modèle rempli ; null si elle n'est plus reconnaissable. */
export function parseRelanceFacts(body: string): RelanceFacts | null {
  const paragraphs = body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/);
  if (paragraphs.length !== 7) return null;
  const [greeting, intro, slot, document, kit, outro, signature] = paragraphs;
  const firstName = /^\s*Bonjour\s+([^,\n]+),\s*$/.exec(greeting)?.[1]?.trim();
  const slotP = withUrl(slot);
  const doc = withUrl(document);
  const kitP = withUrl(kit);
  if (!firstName || !slotP || !doc || !kitP) return null;
  return {
    firstName,
    intro: oneLine(intro),
    slotIntro: slotP.text,
    slotUrl: slotP.url,
    documentIntro: doc.text.replace(/\s*:\s*$/, ""),
    documentUrl: doc.url,
    kitIntro: kitP.text.replace(/\s*:\s*$/, "") + ".",
    kitUrl: kitP.url,
    outro: oneLine(outro),
    signature: signature.split("\n").map((l) => l.trim()).filter(Boolean),
  };
}

const SOCIAL = [
  ["LinkedIn", "https://www.linkedin.com/showcase/startupweek-tech"],
  ["Instagram", "https://www.instagram.com/startupweektech/"],
  ["Facebook", "https://www.facebook.com/startupweektech/"],
] as const;

/** Bouton plein (principal). */
const primaryButton = (label: string, url: string, bg: string = C.mint, fg: string = C.navy, margin = "0 12px 12px 0") =>
  `<a href="${esc(url)}" style="display:inline-block;margin:${margin};padding:16px 24px;border-radius:12px;background-color:${bg};font-size:15px;line-height:1.35;font-weight:700;color:${fg};text-decoration:none;">${esc(label)}&nbsp;&nbsp;→</a>`;

/** Bouton secondaire (contour, sur fond sombre). */
const secondaryButton = (label: string, url: string) =>
  `<a href="${esc(url)}" style="display:inline-block;margin:0 0 12px;padding:15px 20px;border:1px solid #5d7585;border-radius:12px;background-color:${C.navy};font-size:15px;line-height:1.35;font-weight:700;color:#ffffff;text-decoration:none;">${esc(label)}</a>`;

/** Ligne d'étape numérotée : numéro, titre en gras, précision en gris. */
const step = (n: string, title: string, hint: string, url: string, last = false) =>
  `<tr><td style="padding:16px 0;border-top:1px solid ${C.line};${last ? `border-bottom:1px solid ${C.line};` : ""}font-size:15px;line-height:1.5;"><span style="font-size:13px;font-weight:700;color:${C.tealText};">${n}</span>&nbsp;&nbsp;<a href="${esc(url)}" style="font-weight:700;color:${C.ink};text-decoration:none;">${esc(title)}</a><br><span style="color:${C.muted};font-size:14px;">${esc(hint)}</span></td></tr>`;

export function renderRelanceHtml(f: RelanceFacts, baseUrl: string): string {
  const logo = `${baseUrl.replace(/\/+$/, "")}/logo-sw-email.png`;
  const social = SOCIAL.map(([label, url]) => `<a href="${url}" style="color:${C.soft};text-decoration:none;">${label}</a>`).join(" &nbsp;·&nbsp; ");
  const signature = f.signature.map((l, i) => (i === 1 ? `<strong style="color:${C.ink};">${esc(l)}</strong>` : esc(l))).join("<br>");

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body bgcolor="${C.page}" style="margin:0;padding:0;background-color:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Une dernière étape : choisissez votre créneau d'échange de 30 minutes en visio.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.page}" style="background-color:${C.page};"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <tr><td bgcolor="${C.teal}" height="4" style="background-color:${C.teal};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>
  <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:26px 28px 40px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td bgcolor="${C.navy}" style="vertical-align:middle;background-color:${C.navy};"><img src="${esc(logo)}" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0;"><span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:18px;font-weight:700;letter-spacing:.2px;color:#ffffff;">STARTUPWEEK</span></td>
    </tr></table>
    <p style="margin:44px 0 16px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.mint};"><span style="white-space:nowrap;">VOTRE CANDIDATURE</span> <span style="white-space:nowrap;">&nbsp;·&nbsp; DERNIÈRE ÉTAPE</span></p>
    <h1 style="margin:0;font-size:36px;line-height:1.12;font-weight:700;letter-spacing:-.9px;color:#ffffff;">Choisissez votre<br><span style="color:${C.mint};">créneau en visio.</span></h1>
    <p style="margin:22px 0 0;font-size:16px;line-height:1.65;color:#d5dee5;">Bonjour ${esc(f.firstName)},<br><br>${esc(f.intro)}</p>
    <div style="margin:30px 0 0;">
      ${primaryButton("Choisir un créneau", f.slotUrl)}${secondaryButton("Lire la présentation", f.documentUrl)}
    </div>
    <p style="margin:6px 0 0;font-size:12px;color:${C.soft};">30 minutes · en visio · sans engagement</p>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:34px 28px 8px;color:${C.body};font-size:15px;line-height:1.65;">
    <p style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.tealText};">EN TROIS ÉTAPES</p>
    <h2 style="margin:0 0 18px;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-.5px;color:${C.ink};">Simple et rapide.</h2>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
      ${step("01", "Choisissez un créneau", "30 minutes en visio, au moment qui vous arrange.", f.slotUrl)}
      ${step("02", "Lisez la présentation", f.documentIntro, f.documentUrl)}
      ${step("03", "Découvrez le Digital Starter Kit", "Gratuit, pour comprendre les bases avant l'échange.", f.kitUrl, true)}
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 30px;"><tr><td bgcolor="${C.navy}" style="background-color:${C.navy};border-radius:12px;"><a href="${esc(f.slotUrl)}" style="display:inline-block;padding:14px 22px;font-size:15px;font-weight:700;color:${C.mint};text-decoration:none;">Réserver mon échange&nbsp;&nbsp;→</a></td></tr></table>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:0 28px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.tint}" style="background-color:${C.tint};border-left:4px solid ${C.teal};border-radius:12px;padding:22px 20px;color:${C.body};font-size:15px;line-height:1.65;">
      <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.tealText};">GRATUIT · DIGITAL STARTER KIT</p>
      <p style="margin:0 0 16px;">${esc(f.kitIntro)}</p>
      ${primaryButton("Accéder au Digital Starter Kit", f.kitUrl, C.navy, C.mint, "0")}
    </td></tr></table>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:30px 28px 8px;color:${C.body};font-size:15px;line-height:1.65;">
    <p style="margin:0 0 26px;font-size:13px;color:${C.muted};">${esc(f.outro)}</p>
    <p style="margin:0 0 30px;color:${C.body};">${signature}</p>
  </td></tr>
  <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:22px 28px;text-align:center;font-size:12px;line-height:1.7;color:${C.soft};">
    <p style="margin:0 0 8px;color:#ffffff;font-weight:700;">StartupWeek — l'accélérateur pour transformer votre idée en startup viable</p>
    <p style="margin:0;"><a href="https://www.startupweek.tech" style="color:${C.mint};text-decoration:none;">startupweek.tech</a> &nbsp;·&nbsp; ${social}</p>
  </td></tr>
</table></td></tr></table></body></html>`;
}

/** HTML de la relance, ou null si le modèle ne contient plus la structure attendue. */
export function renderRelanceEmail(body: string, baseUrl: string): string | null {
  const facts = parseRelanceFacts(body);
  if (!facts) return null;
  return renderRelanceHtml(facts, baseUrl);
}
