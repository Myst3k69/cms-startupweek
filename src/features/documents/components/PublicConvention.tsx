"use client";

/**
 * Convention / contrat de formation consultable par le stagiaire via un lien personnel (/documents/<jeton>),
 * sans compte : même rendu que l'impression du back-office, bouton « Imprimer / PDF ».
 */
import * as React from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui";
import { ConventionSheet, type ConventionData } from "./ConventionDoc";

export function PublicConvention({ data }: { data: ConventionData }) {
  React.useEffect(() => {
    const html = document.documentElement;
    const prev = html.dataset.theme;
    html.dataset.theme = "light";
    document.title = `Convention de formation — ${data.settings.brand || "StartupWeek"}`;
    return () => {
      if (prev) html.dataset.theme = prev;
    };
  }, [data.settings.brand]);

  return (
    <div className="min-h-dvh bg-surface-3 text-foreground print:bg-transparent">
      <style>{`
        @page { size: A4; margin: 12mm 12mm 14mm; }
        @media print { html, body { background: var(--surface) !important; } a { color: inherit !important; text-decoration: none !important; } }
      `}</style>
      <div className="no-print sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-[210mm] items-center justify-between gap-3 px-4 py-2.5">
          <p className="min-w-0 truncate text-sm text-muted-foreground">Convention de formation · {data.settings.brand || "StartupWeek"}</p>
          <Button size="sm" onClick={() => window.print()}>
            <Printer /> Imprimer / PDF
          </Button>
        </div>
      </div>
      <main className="px-2 py-6 sm:px-6 print:p-0">
        <div className="mx-auto max-w-[210mm] overflow-x-auto rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-10 print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <ConventionSheet data={data} />
        </div>
      </main>
    </div>
  );
}
