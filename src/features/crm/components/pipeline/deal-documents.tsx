"use client";

import * as React from "react";
import { ExternalLink, FileText, Trash2 } from "lucide-react";
import { useCrm } from "@/lib/store";
import { useSession } from "@/lib/hooks";
import type { Deal, DealDocument } from "@/lib/domain/types";
import { date } from "@/lib/format";
import { uid } from "@/lib/utils";
import { supabaseConfigured } from "@/lib/data/supabase";
import { Button, useToast } from "@/components/ui";
import { FileDropzone, type DroppedFile } from "@/features/site/components/file-dropzone";
import { fileSize } from "@/features/site/lib/resource";
import {
  DEAL_DOC_ACCEPT,
  DEAL_DOC_HINT,
  DEAL_DOC_TYPES,
  dealDocumentPath,
  dealDocumentRefusal,
  removeDealDocument,
  signedDealDocumentUrl,
  uploadDealDocument,
} from "../../lib/deal-documents";

/**
 * Documents d'une opportunité (proposition commerciale, cahier des charges…).
 * Fichiers dans le bucket privé « affaires », ouverts par lien signé de courte durée.
 * `locked` : le formulaire de la fiche a des modifications non enregistrées (un ajout
 * rechargerait la fiche et les perdrait).
 */
export function DealDocuments({ deal, editable, locked }: { deal: Deal; editable: boolean; locked: boolean }) {
  const update = useCrm((s) => s.update);
  const { user } = useSession();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [opening, setOpening] = React.useState<string | undefined>();
  const docs = React.useMemo(() => [...(deal.documents ?? [])].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)), [deal.documents]);

  const add = async (f: DroppedFile) => {
    const refusal = dealDocumentRefusal({ name: f.name, ext: f.ext, bytes: f.file.size });
    if (refusal) {
      toast({ title: "Fichier refusé", description: refusal, tone: "danger" });
      return;
    }
    setBusy(true);
    try {
      const contentType = DEAL_DOC_TYPES[f.ext];
      const path = dealDocumentPath(deal.id, f.name, uid("doc").slice(4));
      await uploadDealDocument(f.file, path, contentType);
      const doc: DealDocument = { id: uid("doc"), name: f.name, path, sizeKb: f.sizeKb, contentType, uploadedAt: new Date().toISOString(), uploadedBy: user?.id };
      update("deals", deal.id, { documents: [...(deal.documents ?? []), doc] }, { log: `Document ajouté : ${f.name}` });
      toast({ title: "Document ajouté", description: f.name });
    } catch (e) {
      toast({ title: "Envoi impossible", description: e instanceof Error ? e.message : String(e), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const open = async (doc: DealDocument) => {
    if (!supabaseConfigured) {
      toast({ title: "Mode démo", description: "Le fichier n'a pas été envoyé : il ne peut pas être ouvert." });
      return;
    }
    // Fenêtre ouverte tout de suite (au clic) pour ne pas être bloquée, puis dirigée vers le lien signé.
    const win = window.open("", "_blank");
    setOpening(doc.id);
    try {
      const url = await signedDealDocumentUrl(doc.path);
      if (!url) throw new Error("Lien du document indisponible.");
      if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.location.assign(url);
      }
    } catch (e) {
      win?.close();
      toast({ title: "Ouverture impossible", description: e instanceof Error ? e.message : String(e), tone: "danger" });
    } finally {
      setOpening(undefined);
    }
  };

  const remove = async (doc: DealDocument) => {
    if (!window.confirm(`Supprimer définitivement « ${doc.name} » de cette opportunité ?`)) return;
    try {
      await removeDealDocument(doc.path);
      update("deals", deal.id, { documents: (deal.documents ?? []).filter((d) => d.id !== doc.id) }, { log: `Document supprimé : ${doc.name}` });
      toast({ title: "Document supprimé", description: doc.name });
    } catch (e) {
      toast({ title: "Suppression impossible", description: e instanceof Error ? e.message : String(e), tone: "danger" });
    }
  };

  return (
    <div className="space-y-2.5">
      {docs.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {docs.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <FileText className="size-4 shrink-0 text-faint" aria-hidden="true" />
              <button
                type="button"
                onClick={() => void open(doc)}
                disabled={opening === doc.id}
                className="min-w-0 flex-1 truncate text-left font-medium text-foreground hover:text-accent-text hover:underline"
                title={`Ouvrir ${doc.name}`}
              >
                {doc.name}
              </button>
              <span className="tabular text-xs text-muted-foreground">
                {fileSize(doc.sizeKb)} · {date(doc.uploadedAt)}
              </span>
              <Button size="xs" variant="ghost" onClick={() => void open(doc)} disabled={opening === doc.id} aria-label={`Ouvrir ${doc.name}`}>
                <ExternalLink />
              </Button>
              {editable ? (
                <Button size="xs" variant="ghost" onClick={() => void remove(doc)} aria-label={`Supprimer ${doc.name}`}>
                  <Trash2 />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Aucun document joint.</p>
      )}
      {editable ? (
        locked ? (
          <p className="text-xs text-muted-foreground">Enregistrez ou annulez vos modifications pour pouvoir ajouter un document.</p>
        ) : (
          <FileDropzone
            onFile={(f) => void add(f)}
            busy={busy}
            accept={DEAL_DOC_ACCEPT}
            hint={`${DEAL_DOC_HINT} Stockage privé : lien d'ouverture valable 2 minutes.`}
            demoHint=" Démo : le fichier n'est pas envoyé."
          />
        )
      ) : null}
    </div>
  );
}
