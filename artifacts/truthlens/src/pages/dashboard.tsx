import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { toast } from "sonner";
import { Link } from "wouter";
import {
  Upload,
  FileText,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  ChevronRight,
  Loader2,
  ExternalLink,
  Shield,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useExtractClaims, useVerifyClaims } from "@workspace/api-client-react";
import type { Claim, VerifiedClaim, VerificationSummary, PdfUploadResult } from "@workspace/api-client-react";

type Step = "idle" | "uploading" | "extracting" | "verifying" | "done" | "error";

const STEP_LABELS: Record<Step, string> = {
  idle: "Ready",
  uploading: "Uploading PDF...",
  extracting: "Extracting Claims...",
  verifying: "Verifying Claims...",
  done: "Complete",
  error: "Error",
};

const STEP_ORDER: Step[] = ["uploading", "extracting", "verifying", "done"];

function StatusBadge({ status }: { status: string }) {
  if (status === "VERIFIED") {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20 font-mono text-xs">
        <CheckCircle2 className="w-3 h-3 mr-1" />
        VERIFIED
      </Badge>
    );
  }
  if (status === "INACCURATE") {
    return (
      <Badge className="bg-amber-500/15 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 font-mono text-xs">
        <AlertTriangle className="w-3 h-3 mr-1" />
        INACCURATE
      </Badge>
    );
  }
  return (
    <Badge className="bg-red-500/15 text-red-400 border border-red-500/30 hover:bg-red-500/20 font-mono text-xs">
      <XCircle className="w-3 h-3 mr-1" />
      FALSE
    </Badge>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const color =
    value >= 0.8
      ? "bg-emerald-500"
      : value >= 0.5
      ? "bg-amber-500"
      : "bg-red-500";
  return (
    <div className="flex items-center gap-2 min-w-[80px]">
      <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs font-mono text-muted-foreground w-8 text-right">{pct}%</span>
    </div>
  );
}

function StepIndicator({ current }: { current: Step }) {
  const steps: { key: Step; label: string }[] = [
    { key: "uploading", label: "Upload" },
    { key: "extracting", label: "Extract" },
    { key: "verifying", label: "Verify" },
    { key: "done", label: "Done" },
  ];

  const currentIdx = STEP_ORDER.indexOf(current);

  return (
    <div className="flex items-center gap-2 justify-center" data-testid="step-indicator">
      {steps.map((step, i) => {
        const stepIdx = STEP_ORDER.indexOf(step.key);
        const isActive = step.key === current;
        const isDone = current !== "idle" && current !== "error" && stepIdx < currentIdx;
        const isPending = stepIdx > currentIdx || current === "idle";

        return (
          <div key={step.key} className="flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border transition-all ${
                  isActive
                    ? "border-primary bg-primary text-primary-foreground animate-pulse"
                    : isDone
                    ? "border-emerald-500 bg-emerald-500/20 text-emerald-400"
                    : "border-border bg-muted text-muted-foreground"
                }`}
              >
                {isDone ? <CheckCircle2 className="w-3 h-3" /> : i + 1}
              </div>
              <span
                className={`text-xs font-medium font-mono transition-colors ${
                  isActive ? "text-foreground" : isDone ? "text-emerald-400" : "text-muted-foreground"
                }`}
              >
                {step.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <ChevronRight className={`w-3 h-3 ${isDone ? "text-emerald-400" : "text-muted-foreground/40"}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function Dashboard() {
  const [step, setStep] = useState<Step>("idle");
  const [uploadResult, setUploadResult] = useState<PdfUploadResult | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [results, setResults] = useState<VerifiedClaim[]>([]);
  const [summary, setSummary] = useState<VerificationSummary | null>(null);

  const extractMutation = useExtractClaims();
  const verifyMutation = useVerifyClaims();

  const runPipeline = useCallback(async (file: File) => {
    try {
      // Step 1: Upload
      setStep("uploading");
      const formData = new FormData();
      formData.append("file", file);

      const uploadRes = await fetch(`${import.meta.env.BASE_URL}api/factcheck/upload`.replace(/\/+/g, "/"), {
        method: "POST",
        body: formData,
      });

      if (!uploadRes.ok) {
        const err = await uploadRes.json().catch(() => ({ error: "Upload failed" })) as { error: string };
        throw new Error(err.error);
      }

      const uploadData = await uploadRes.json() as PdfUploadResult;
      setUploadResult(uploadData);
      toast.success(`Uploaded: ${uploadData.filename} (${uploadData.pageCount} pages, ${uploadData.wordCount} words)`);

      // Step 2: Extract
      setStep("extracting");
      const extractResult = await extractMutation.mutateAsync({
        data: { sessionId: uploadData.sessionId, text: uploadData.text },
      });
      setClaims(extractResult.claims);
      toast.success(`Extracted ${extractResult.totalClaims} claims`);

      // Step 3: Verify
      setStep("verifying");
      const verifyResult = await verifyMutation.mutateAsync({
        data: { sessionId: uploadData.sessionId, claims: extractResult.claims },
      });
      setResults(verifyResult.results);
      setSummary(verifyResult.summary);
      toast.success("Verification complete");

      setStep("done");
    } catch (err) {
      setStep("error");
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    }
  }, [extractMutation, verifyMutation]);

  const onDrop = useCallback(
    (accepted: File[], rejected: { file: File }[]) => {
      if (rejected.length > 0) {
        toast.error("Only PDF files are accepted");
        return;
      }
      if (accepted[0]) {
        setUploadResult(null);
        setClaims([]);
        setResults([]);
        setSummary(null);
        runPipeline(accepted[0]);
      }
    },
    [runPipeline]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "application/pdf": [".pdf"] },
    maxFiles: 1,
    disabled: step !== "idle" && step !== "done" && step !== "error",
  });

  const isRunning = step !== "idle" && step !== "done" && step !== "error";

  const handleDownloadReport = async () => {
    if (!uploadResult || !results.length || !summary) return;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/factcheck/report`.replace(/\/+/g, "/"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: uploadResult.sessionId,
          filename: uploadResult.filename,
          results,
          summary,
        }),
      });
      if (!res.ok) throw new Error("Failed to generate report");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `truthlens-report.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Report downloaded");
    } catch {
      toast.error("Failed to download report");
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-screen-xl">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-2">
          <Shield className="w-5 h-5 text-primary" />
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Fact Analysis</span>
        </div>
        <h1 className="text-2xl font-bold font-mono tracking-tight">
          Upload a document to fact-check
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          TruthLens extracts claims, searches the web, and flags inaccuracies using AI.
        </p>
      </div>

      {/* Upload Zone */}
      <Card className="mb-6 border-border/50">
        <CardContent className="p-0">
          <div
            {...getRootProps()}
            data-testid="upload-dropzone"
            className={`relative rounded-lg border-2 border-dashed p-10 text-center cursor-pointer transition-all duration-200 ${
              isDragActive
                ? "border-primary bg-primary/5"
                : isRunning
                ? "border-border/30 bg-muted/20 cursor-not-allowed opacity-60"
                : "border-border/50 hover:border-primary/50 hover:bg-primary/5"
            }`}
          >
            <input {...getInputProps()} data-testid="input-file" />
            {isRunning ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-10 h-10 text-primary animate-spin" />
                <p className="text-sm font-mono font-medium">{STEP_LABELS[step]}</p>
                <StepIndicator current={step} />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <div className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors ${isDragActive ? "bg-primary/20" : "bg-muted"}`}>
                  {isDragActive ? (
                    <FileText className="w-7 h-7 text-primary" />
                  ) : (
                    <Upload className="w-7 h-7 text-muted-foreground" />
                  )}
                </div>
                <div>
                  <p className="font-medium text-sm">
                    {isDragActive ? "Drop your PDF here" : "Drag & drop a PDF, or click to browse"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">PDF files up to 20MB, multi-page supported</p>
                </div>
                {(step === "done" || step === "error") && (
                  <Button size="sm" variant="outline" data-testid="button-new-upload">
                    Check another document
                  </Button>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Running progress */}
      {isRunning && (
        <div className="mb-6">
          <Progress value={step === "uploading" ? 25 : step === "extracting" ? 55 : 85} className="h-1" />
        </div>
      )}

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6" data-testid="summary-cards">
          {[
            { label: "Total Claims", value: summary.total, color: "text-foreground" },
            { label: "Verified", value: summary.verified, color: "text-emerald-400" },
            { label: "Inaccurate", value: summary.inaccurate, color: "text-amber-400" },
            { label: "False", value: summary.false ?? 0, color: "text-red-400" },
          ].map((stat) => (
            <Card key={stat.label} className="border-border/50" data-testid={`stat-${stat.label.toLowerCase().replace(" ", "-")}`}>
              <CardContent className="p-4">
                <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">{stat.label}</p>
                <p className={`text-3xl font-bold font-mono ${stat.color}`}>{stat.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* PDF Preview + extracted text */}
      {uploadResult && claims.length > 0 && step !== "verifying" && (
        <Card className="mb-6 border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-mono flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              {uploadResult.filename}
              <span className="text-muted-foreground font-normal">— {claims.length} claims extracted</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2" data-testid="claims-list">
              {claims.map((claim) => (
                <Badge
                  key={claim.id}
                  variant="outline"
                  className="text-xs font-mono max-w-xs truncate"
                  data-testid={`claim-badge-${claim.id}`}
                >
                  <span className="capitalize text-primary/70 mr-1">[{claim.type}]</span>
                  <span className="truncate">{claim.text}</span>
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Results Table */}
      {results.length > 0 && (
        <Card className="border-border/50" data-testid="results-table">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-mono flex items-center gap-2">
              Verification Results
              <Badge variant="outline" className="font-mono text-xs">{results.length} claims</Badge>
            </CardTitle>
            <Button
              size="sm"
              variant="outline"
              onClick={handleDownloadReport}
              data-testid="button-download-report"
              className="gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Download Report
            </Button>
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
                  {results.map((result) => (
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
      )}

      {/* Session Link */}
      {uploadResult && step === "done" && (
        <div className="mt-4 text-center">
          <Link href="/sessions">
            <Button variant="ghost" size="sm" className="text-xs text-muted-foreground gap-1">
              View all past sessions
              <ChevronRight className="w-3 h-3" />
            </Button>
          </Link>
        </div>
      )}
    </div>
  );
}
