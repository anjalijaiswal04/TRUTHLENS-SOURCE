import { useParams, Link } from "wouter";
import {
  ArrowLeft,
  FileText,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  Download,
  Clock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useGetSession, getGetSessionQueryKey } from "@workspace/api-client-react";
import type { VerifiedClaim } from "@workspace/api-client-react";

function StatusBadge({ status }: { status: string }) {
  if (status === "VERIFIED") {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-mono text-xs">
        <CheckCircle2 className="w-3 h-3 mr-1" /> VERIFIED
      </Badge>
    );
  }
  if (status === "INACCURATE") {
    return (
      <Badge className="bg-amber-500/15 text-amber-400 border border-amber-500/30 font-mono text-xs">
        <AlertTriangle className="w-3 h-3 mr-1" /> INACCURATE
      </Badge>
    );
  }
  return (
    <Badge className="bg-red-500/15 text-red-400 border border-red-500/30 font-mono text-xs">
      <XCircle className="w-3 h-3 mr-1" /> FALSE
    </Badge>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const color = value >= 0.8 ? "bg-emerald-500" : value >= 0.5 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2 min-w-[80px]">
      <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono text-muted-foreground w-8 text-right">{pct}%</span>
    </div>
  );
}

function formatDate(isoString: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(isoString));
}

function SessionDetailSkeleton() {
  return (
    <div className="container mx-auto px-4 py-8 max-w-screen-xl space-y-6">
      <Skeleton className="h-6 w-32" />
      <div className="grid grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

export default function SessionDetail() {
  const params = useParams<{ id: string }>();
  const sessionId = params.id;

  const { data: session, isLoading, error } = useGetSession(sessionId, {
    query: { enabled: !!sessionId, queryKey: getGetSessionQueryKey(sessionId) },
  });

  const handleDownloadReport = async () => {
    if (!session) return;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/factcheck/report`.replace(/\/+/g, "/"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.id,
          filename: session.filename,
          results: session.results,
          summary: session.summary,
        }),
      });
      if (!res.ok) throw new Error("Report generation failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `truthlens-report-${session.id.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Report downloaded");
    } catch {
      toast.error("Failed to download report");
    }
  };

  if (isLoading) return <SessionDetailSkeleton />;

  if (error || !session) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-screen-xl text-center" data-testid="session-error">
        <p className="text-muted-foreground text-sm">Session not found or failed to load.</p>
        <Link href="/sessions">
          <Button variant="ghost" size="sm" className="mt-4 gap-1.5">
            <ArrowLeft className="w-4 h-4" />
            Back to sessions
          </Button>
        </Link>
      </div>
    );
  }

  const { summary } = session;

  return (
    <div className="container mx-auto px-4 py-8 max-w-screen-xl" data-testid="session-detail">
      {/* Back link */}
      <Link href="/sessions">
        <Button variant="ghost" size="sm" className="mb-6 gap-1.5 -ml-2 text-muted-foreground hover:text-foreground" data-testid="button-back">
          <ArrowLeft className="w-4 h-4" />
          All sessions
        </Button>
      </Link>

      {/* File info */}
      <div className="flex items-start justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <FileText className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-bold font-mono tracking-tight truncate" data-testid="text-session-filename">
              {session.filename}
            </h1>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="w-3 h-3" />
            <span>{formatDate(session.createdAt)}</span>
            <span className="text-muted-foreground/40">·</span>
            <span className="font-mono">{session.results.length} claims verified</span>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleDownloadReport}
          className="gap-1.5 flex-shrink-0"
          data-testid="button-download-report"
        >
          <Download className="w-3.5 h-3.5" />
          Report
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6" data-testid="summary-cards">
        {[
          { label: "Total Claims", value: summary.total, color: "text-foreground" },
          { label: "Verified", value: summary.verified, color: "text-emerald-400" },
          { label: "Inaccurate", value: summary.inaccurate, color: "text-amber-400" },
          { label: "False", value: summary.false ?? 0, color: "text-red-400" },
        ].map((stat) => (
          <Card key={stat.label} className="border-border/50">
            <CardContent className="p-4">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">{stat.label}</p>
              <p className={`text-3xl font-bold font-mono ${stat.color}`}>{stat.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* PDF Text Preview */}
      {session.text && (
        <Card className="mb-6 border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-mono text-muted-foreground">Document Text Preview</CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-32">
              <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap" data-testid="text-document-preview">
                {session.text.slice(0, 1000)}{session.text.length > 1000 ? "…" : ""}
              </p>
            </ScrollArea>
          </CardContent>
        </Card>
      )}

      {/* Results Table */}
      <Card className="border-border/50" data-testid="results-table">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-mono flex items-center gap-2">
            Verification Results
            <Badge variant="outline" className="font-mono text-xs">{session.results.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ScrollArea className="max-h-[600px]">
            <Table>
              <TableHeader>
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground w-[35%]">Claim</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground w-[10%]">Status</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground w-[12%]">Confidence</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground w-[20%]">Explanation</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground w-[15%]">Corrected Fact</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground w-[8%]">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {session.results.map((result: VerifiedClaim) => (
                  <TableRow
                    key={result.id}
                    className="border-border/30 hover:bg-muted/30 align-top"
                    data-testid={`row-claim-${result.id}`}
                  >
                    <TableCell className="py-3">
                      <p className="text-xs leading-relaxed">{result.text}</p>
                      <Badge variant="outline" className="mt-1 text-[10px] font-mono capitalize opacity-60">
                        {result.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3">
                      <StatusBadge status={result.status} />
                    </TableCell>
                    <TableCell className="py-3">
                      <ConfidenceBar value={result.confidence} />
                    </TableCell>
                    <TableCell className="py-3">
                      <p className="text-xs text-muted-foreground leading-relaxed">{result.explanation}</p>
                    </TableCell>
                    <TableCell className="py-3">
                      {result.correctedFact ? (
                        <p className="text-xs text-amber-400/90 leading-relaxed">{result.correctedFact}</p>
                      ) : (
                        <span className="text-xs text-muted-foreground/40">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-3">
                      {result.sourceUrl ? (
                        <a
                          href={result.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-primary hover:underline flex items-center gap-1"
                          data-testid={`link-source-${result.id}`}
                        >
                          {result.sourceTitle
                            ? result.sourceTitle.slice(0, 20) + (result.sourceTitle.length > 20 ? "…" : "")
                            : "View"}
                          <ExternalLink className="w-3 h-3 flex-shrink-0" />
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground/40">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  );
}
