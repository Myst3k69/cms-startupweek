import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicConvention } from "@/features/documents/components/PublicConvention";
import { loadConvention } from "@/lib/server/public-convention";

/**
 * Lien court vers la convention / le contrat de formation (/c/<code>) : même page que
 * /documents/<jeton>, avec le début du jeton comme code (lien plus lisible dans un email).
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { absolute: "Votre contrat de formation — StartupWeek" }, robots: { index: false, follow: false } };

export default async function ShortConventionPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const data = await loadConvention({ code });
  if (!data) notFound();
  return <PublicConvention data={data} />;
}
