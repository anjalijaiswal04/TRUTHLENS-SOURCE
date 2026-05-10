import { Link } from "wouter";
import { History, FileText, CheckCircle2, AlertTriangle, XCircle, ChevronRight, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useListSessions } from "@workspace/api-client-react";

function SessionSkeleton() {
  return (
    <Card className="border-border/50">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-5 w-16" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function formatDate(isoString: string) {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function Sessions() {
  const { data: sessions, isLoading } = useListSessions();

  return (
    <div className="container mx-auto px-4 py-8 max-w-screen-xl">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-2">
          <History className="w-5 h-5 text-primary" />
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">History</span>
        </div>
        <h1 className="text-2xl font-bold font-mono tracking-tight">Recent Sessions</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Previous fact-checking sessions and their results.
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-3" data-testid="sessions-loading">
          {Array.from({ length: 5 }).map((_, i) => (
            <SessionSkeleton key={i} />
          ))}
        </div>
      ) : !sessions || sessions.length === 0 ? (
        <Card className="border-border/50 border-dashed" data-testid="sessions-empty">
          <CardContent className="p-12 text-center">
            <History className="w-10 h-10 text-muted-foreground/30 mx-auto mb-4" />
            <p className="text-sm font-medium text-muted-foreground">No sessions yet</p>
            <p className="text-xs text-muted-foreground/60 mt-1">Upload a PDF on the dashboard to start fact-checking</p>
            <Link href="/">
              <button className="mt-4 text-xs text-primary hover:underline font-mono">
                Go to dashboard
              </button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="sessions-list">
          {sessions.map((session) => {
            const total = session.totalClaims;
            const verifiedPct = total > 0 ? Math.round((session.verified / total) * 100) : 0;

            return (
              <Link key={session.id} href={`/sessions/${session.id}`}>
                <Card
                  className="border-border/50 hover:border-primary/30 hover:bg-muted/20 transition-all cursor-pointer group"
                  data-testid={`card-session-${session.id}`}
                >
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0 group-hover:bg-primary/10 transition-colors">
                          <FileText className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate" data-testid={`text-filename-${session.id}`}>
                            {session.filename}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1 text-xs text-muted-foreground">
                            <Clock className="w-3 h-3" />
                            <span>{formatDate(session.createdAt)}</span>
                            <span className="text-muted-foreground/40">·</span>
                            <span className="font-mono">{total} claims</span>
                          </div>
                          {total > 0 && (
                            <div className="mt-2 flex items-center gap-1.5">
                              <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden max-w-[120px]">
                                <div
                                  className="h-full bg-emerald-500 rounded-full transition-all"
                                  style={{ width: `${verifiedPct}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-mono text-muted-foreground">{verifiedPct}% verified</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        {session.verified > 0 && (
                          <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-xs font-mono gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {session.verified}
                          </Badge>
                        )}
                        {session.inaccurate > 0 && (
                          <Badge className="bg-amber-500/15 text-amber-400 border border-amber-500/30 text-xs font-mono gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            {session.inaccurate}
                          </Badge>
                        )}
                        {(session.false ?? 0) > 0 && (
                          <Badge className="bg-red-500/15 text-red-400 border border-red-500/30 text-xs font-mono gap-1">
                            <XCircle className="w-3 h-3" />
                            {session.false}
                          </Badge>
                        )}
                        <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors ml-1" />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
