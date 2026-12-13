/**
 * Documents joints aux opportunités : bucket PRIVÉ « affaires » de Supabase Storage.
 *
 * Mode supabase : envoi avec la session de l'utilisateur (policies storage.objects sur la
 * section « pipeline ») ; lecture par lien signé de courte durée, jamais par URL publique.
 * Mode démo : rien n'est envoyé ; le document est listé mais ne peut pas être ouvert.
 */
import { getSupabase } from "@/lib/data/supabase";
import { slugify } from "@/lib/utils";

const BUCKET = "affaires";
/** Durée de validité d'un lien d'ouverture, en secondes. */
const SIGNED_URL_SECONDS = 120;

/** Extensions acceptées → type MIME imposé (= allowed_mime_types du bucket). */
export const DEAL_DOC_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  txt: "text/plain",
  zip: "application/zip",
};
export const DEAL_DOC_ACCEPT = Object.keys(DEAL_DOC_TYPES).map((e) => `.${e}`).join(",");
export const DEAL_DOC_HINT = "PDF, Word, Excel, PowerPoint, image, texte ou ZIP — 20 Mo maximum.";
/** Taille maximale, en octets (= file_size_limit du bucket). */
export const DEAL_DOC_MAX_BYTES = 20 * 1024 * 1024;

/** Motif de refus d'un fichier (type ou taille), sinon undefined. */
export function dealDocumentRefusal(f: { name: string; ext: string; bytes: number }): string | undefined {
  if (!Object.hasOwn(DEAL_DOC_TYPES, f.ext)) return `${f.name} : type de fichier non accepté (${DEAL_DOC_HINT})`;
  if (f.bytes > DEAL_DOC_MAX_BYTES) return `${f.name} dépasse 20 Mo, la taille maximale acceptée.`;
  return undefined;
}

/** Chemin dans le bucket : un dossier par opportunité, nom lisible + aléa (jamais écrasé). */
export function dealDocumentPath(dealId: string, fileName: string, suffix: string): string {
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "bin";
  return `${dealId}/${suffix}-${slugify(base) || "document"}.${ext}`;
}

function describeStorageError(error: { message: string; statusCode?: string }): string {
  switch (error.statusCode) {
    case "401":
    case "403":
      return "Envoi refusé : vos droits ne permettent pas de modifier le pipeline.";
    case "413":
      return "Fichier trop volumineux : 20 Mo maximum.";
    case "415":
      return `Type de fichier refusé (${DEAL_DOC_HINT})`;
    case "404":
      return "Stockage introuvable : le bucket « affaires » n'existe pas dans Supabase.";
    default:
      return error.message;
  }
}

/** Envoie le fichier ; erreur au message lisible en cas de refus. Sans effet en démo. */
export async function uploadDealDocument(file: File, path: string, contentType: string): Promise<void> {
  const c = getSupabase();
  if (!c) return;
  const body = new File([file], file.name, { type: contentType });
  const { error } = await c.storage.from(BUCKET).upload(path, body, { upsert: false, contentType });
  if (error) throw new Error(describeStorageError(error));
}

/** Lien signé de courte durée pour ouvrir le document (undefined en démo). */
export async function signedDealDocumentUrl(path: string, downloadName?: string): Promise<string | undefined> {
  const c = getSupabase();
  if (!c) return undefined;
  const { data, error } = await c.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS, downloadName ? { download: downloadName } : undefined);
  if (error || !data?.signedUrl) throw new Error(error ? describeStorageError(error) : "Lien du document indisponible.");
  return data.signedUrl;
}

/** Supprime le fichier du bucket (l'entrée de la liste est retirée par l'appelant). */
export async function removeDealDocument(path: string): Promise<void> {
  const c = getSupabase();
  if (!c) return;
  const { error } = await c.storage.from(BUCKET).remove([path]);
  if (error) throw new Error(describeStorageError(error));
}
