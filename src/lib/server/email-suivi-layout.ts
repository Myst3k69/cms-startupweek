/**
 * Mise en page de l'email de suivi après entretien (modèle `tpl_suivi_entretien`).
 *
 * Le contenu reste celui du modèle (modifiable dans Emails → Modèles) : on relit ses huit paragraphes
 * et ses trois liens (page /decouvrir, Digital Starter Kit, prise de rendez-vous) pour les placer dans
 * une mise en page à la charte StartupWeek. Les textes sont repris tels quels ; seuls les libellés des
 * boutons et des trois repères « Ce que vous obtenez » sont propres à la mise en page. Si le modèle a
 * été réécrit au point qu'on n'y retrouve plus cette structure, la fonction renvoie null et l'envoi
 * garde le rendu texte habituel (`renderEmail`).
 *
 * Compatibilité (Gmail, Outlook, Apple Mail) : tableaux, styles en ligne, fonds en `bgcolor` +
 * `background-color` (pas de dégradé : Gmail ignore toute la déclaration), polices de secours.
 */
export const SUIVI_TEMPLATE_ID = "tpl_suivi_entretien";

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);

const C = { navy: "#0d1a25", mint: "#86e8d4", teal: "#3f9f93", tealText: "#2f8277", ink: "#0d1a25", body: "#314659", muted: "#46596a", soft: "#8aa0af", line: "#d9e4e6", page: "#e9eef0", tint: "#eef7f5" };

export interface SuiviFacts {
  firstName: string;
  title: string;
  intro: string;
  concept: string;
  documentIntro: string;
  documentUrl: string;
  kitIntro: string;
  kitUrl: string;
  bookingIntro: string;
  bookingUrl: string;
  bookingOutro: string;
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

/** Relit la structure du modèle rempli ; null si elle n'est plus reconnaissable. */
export function parseSuiviFacts(subject: string, body: string): SuiviFacts | null {
  const paragraphs = body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/);
  if (paragraphs.length !== 8) return null;
  const [greeting, intro, concept, document, kit, booking, outro, signature] = paragraphs;
  const firstName = /^\s*Bonjour\s+([^,\n]+),\s*$/.exec(greeting)?.[1]?.trim();
  const doc = withUrl(document);
  const kitP = withUrl(kit);
  const bookingP = withUrl(booking);
  if (!firstName || !subject.trim() || !doc || !kitP || !bookingP) return null;
  return {
    firstName,
    title: subject.trim(),
    intro: intro.replace(/\s*\n\s*/g, " "),
    concept: concept.replace(/\s*\n\s*/g, " "),
    documentIntro: doc.text,
    documentUrl: doc.url,
    kitIntro: kitP.text,
    kitUrl: kitP.url,
    bookingIntro: bookingP.text,
    bookingUrl: bookingP.url,
    bookingOutro: outro.replace(/\s*\n\s*/g, " "),
    signature: signature.split("\n").map((l) => l.trim()).filter(Boolean),
  };
}

const SOCIAL = [
  ["LinkedIn", "https://www.linkedin.com/showcase/startupweek-tech"],
  ["Instagram", "https://www.instagram.com/startupweektech/"],
  ["Facebook", "https://www.facebook.com/startupweektech/"],
] as const;

/** Bouton plein (principal) : cellule à fond pour Outlook, lien en bloc en ligne pour le passage à la ligne sur mobile. */
const primaryButton = (label: string, url: string, bg: string = C.mint, fg: string = C.navy, margin = "0 10px 10px 0") =>
  `<a href="${esc(url)}" style="display:inline-block;margin:${margin};padding:16px 24px;border-radius:12px;background-color:${bg};font-size:15px;font-weight:700;color:${fg};text-decoration:none;white-space:nowrap;">${esc(label)}&nbsp;&nbsp;→</a>`;

/** Bouton secondaire (contour). */
const secondaryButton = (label: string, url: string, onDark = true) =>
  `<a href="${esc(url)}" style="display:inline-block;margin:0 10px 10px 0;padding:15px 20px;border:1px solid ${onDark ? "#5d7585" : C.line};border-radius:12px;background-color:${onDark ? C.navy : "#ffffff"};font-size:15px;font-weight:700;color:${onDark ? "#ffffff" : C.ink};text-decoration:none;white-space:nowrap;">${esc(label)}</a>`;

/** Repère « Ce que vous obtenez » : trois cellules de 33 % côte à côte, libellés courts pour tenir sur mobile. */
const highlight = (figure: string, caption: string) =>
  `<td width="33%" valign="top" style="padding:0 6px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.tint}" style="background-color:${C.tint};border-radius:12px;padding:16px 14px;"><span style="display:block;font-size:22px;line-height:1.15;font-weight:700;letter-spacing:-.4px;color:${C.ink};">${esc(figure)}</span><span style="display:block;margin-top:6px;font-size:12px;line-height:1.45;color:${C.muted};">${esc(caption)}</span></td></tr></table></td>`;

/** Titre en deux temps : la partie après la première virgule passe en menthe. */
function heroTitle(title: string): string {
  const i = title.indexOf(", ");
  if (i < 0) return esc(title);
  return `${esc(title.slice(0, i + 1))}<br><span style="color:${C.mint};">${esc(title.slice(i + 2))}</span>`;
}

export function renderSuiviHtml(f: SuiviFacts, baseUrl: string): string {
  const logo = `${baseUrl.replace(/\/+$/, "")}/logo-sw-email.png`;
  const social = SOCIAL.map(([label, url]) => `<a href="${url}" style="color:${C.soft};text-decoration:none;">${label}</a>`).join(" &nbsp;·&nbsp; ");
  const signature = f.signature.map((l, i) => (i === 1 ? `<strong style="color:${C.ink};">${esc(l)}</strong>` : esc(l))).join("<br>");

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body bgcolor="${C.page}" style="margin:0;padding:0;background-color:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(f.intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.page}" style="background-color:${C.page};"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;font-family:Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <tr><td bgcolor="${C.teal}" height="4" style="background-color:${C.teal};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>
  <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:26px 36px 40px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td bgcolor="${C.navy}" style="vertical-align:middle;background-color:${C.navy};"><img src="${esc(logo)}" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0;"><span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:18px;font-weight:700;letter-spacing:.2px;color:#ffffff;">STARTUPWEEK</span></td>
    </tr></table>
    <h1 style="margin:44px 0 0;font-size:34px;line-height:1.15;font-weight:700;letter-spacing:-.8px;color:#ffffff;">${heroTitle(f.title)}</h1>
    <p style="margin:22px 0 0;font-size:16px;line-height:1.65;color:#d5dee5;">Bonjour ${esc(f.firstName)},<br><br>${esc(f.intro)}</p>
    <div style="margin:30px 0 0;">
      ${primaryButton("Lire la présentation", f.documentUrl)}${secondaryButton("Digital Starter Kit", f.kitUrl)}
    </div>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:34px 36px 8px;color:${C.body};font-size:15px;line-height:1.65;">
    <p style="margin:0 0 14px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.tealText};">CE QUE VOUS OBTENEZ</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;"><tr>
      ${highlight("7 jours", "d'immersion intensive")}${highlight("1 application", "en ligne, testable")}${highlight("Mentors + IA", "sans savoir programmer")}
    </tr></table>
    <p style="margin:0 0 26px;">${esc(f.concept)}</p>

    <p style="margin:0 0 16px;">${esc(f.documentIntro)}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 30px;"><tr><td bgcolor="${C.navy}" style="background-color:${C.navy};border-radius:12px;"><a href="${esc(f.documentUrl)}" style="display:inline-block;padding:14px 22px;font-size:15px;font-weight:700;color:${C.mint};text-decoration:none;white-space:nowrap;">Lire la présentation&nbsp;&nbsp;→</a></td></tr></table>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:0 36px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.tint}" style="background-color:${C.tint};border-left:4px solid ${C.teal};border-radius:12px;padding:24px 26px;color:${C.body};font-size:15px;line-height:1.65;">
      <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:2.4px;color:${C.tealText};">GRATUIT · DIGITAL STARTER KIT</p>
      <p style="margin:0 0 16px;">${esc(f.kitIntro)}</p>
      ${primaryButton("Accéder au Digital Starter Kit", f.kitUrl, C.navy, C.mint, "0")}
    </td></tr></table>
  </td></tr>
  <tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:30px 36px 8px;color:${C.body};font-size:15px;line-height:1.65;">
    <p style="margin:0 0 16px;">${esc(f.bookingIntro)}</p>
    <div style="margin:0 0 12px;">${primaryButton("Réserver un échange en visio", f.bookingUrl)}</div>
    <p style="margin:0 0 26px;">${esc(f.bookingOutro)}</p>
    <p style="margin:0 0 30px;color:${C.body};">${signature}</p>
  </td></tr>
  <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:22px 36px;text-align:center;font-size:12px;line-height:1.7;color:${C.soft};">
    <p style="margin:0 0 8px;color:#ffffff;font-weight:700;">StartupWeek — l'accélérateur pour transformer votre idée en startup viable</p>
    <p style="margin:0;"><a href="https://www.startupweek.tech" style="color:${C.mint};text-decoration:none;">startupweek.tech</a> &nbsp;·&nbsp; ${social}</p>
  </td></tr>
</table></td></tr></table></body></html>`;
}

/** HTML de l'email de suivi, ou null si le modèle ne contient plus la structure attendue. */
export function renderSuiviEmail(subject: string, body: string, baseUrl: string): string | null {
  const facts = parseSuiviFacts(subject, body);
  if (!facts) return null;
  return renderSuiviHtml(facts, baseUrl);
}
