import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { ResultReport } from "@/components/result/ResultReport";
import { getResultPdfViewFn } from "@/lib/journey.functions";

export const Route = createFileRoute("/relatorio/$sessionId")({
  validateSearch: (search: Record<string, unknown>) => ({
    assinatura: typeof search["assinatura"] === "string" ? search["assinatura"] : "",
  }),
  component: PdfResultPage,
});

function PdfResultPage() {
  const { sessionId } = Route.useParams();
  const { assinatura } = Route.useSearch();
  const getResult = useServerFn(getResultPdfViewFn);
  const query = useQuery({
    queryKey: ["pdf-result", sessionId, assinatura],
    queryFn: () => getResult({ data: { sessionId, signature: assinatura } }),
    retry: false,
  });

  if (query.isLoading) return <main className="p-10">Montando relatorio...</main>;
  if (!query.data?.completed || !query.data.result) {
    return <main className="p-10">Relatorio indisponivel.</main>;
  }
  return (
    <div data-pdf-result-ready="true">
      <ResultReport company={query.data.session.company} result={query.data.result} />
    </div>
  );
}
