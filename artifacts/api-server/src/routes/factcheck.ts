import { Router } from "express";
import multer from "multer";
import { randomUUID } from "crypto";
import pdfParse from "pdf-parse";
import PDFDocument from "pdfkit";
import { db } from "@workspace/db";
import { sessionsTable, claimsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { ai } from "@workspace/integrations-gemini-ai";
import { batchProcess } from "@workspace/integrations-gemini-ai/batch";
import {
  ExtractClaimsBody,
  VerifyClaimsBody,
  GenerateReportBody,
  GetSessionParams,
} from "@workspace/api-zod";

const router = Router();

// Multer for in-memory file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are allowed"));
    }
  },
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
});

// POST /api/factcheck/upload
router.post("/factcheck/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No PDF file uploaded" });
      return;
    }

    const data = await pdfParse(req.file.buffer);
    const text = data.text.trim();
    const pageCount = data.numpages;
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const sessionId = randomUUID();

    await db.insert(sessionsTable).values({
      id: sessionId,
      filename: req.file.originalname,
      text,
      pageCount,
      wordCount,
    });

    res.json({ sessionId, filename: req.file.originalname, pageCount, text, wordCount });
  } catch (err) {
    req.log.error({ err }, "PDF upload failed");
    res.status(400).json({ error: "Failed to process PDF file" });
  }
});

// POST /api/factcheck/extract
router.post("/factcheck/extract", async (req, res) => {
  const parsed = ExtractClaimsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { sessionId, text } = parsed.data;

  try {
    const prompt = `You are a fact-checking assistant. Extract all verifiable factual claims from the following text.
Focus on: statistics, dates, financial figures, percentages, technical claims, and any concrete factual assertions.
Do NOT include opinions, hypotheticals, or subjective statements.

For each claim, output a JSON array where each element has:
- "id": unique short string (e.g. "claim_1", "claim_2")
- "text": the exact claim text (keep it concise but complete)
- "type": one of ["statistic", "date", "financial", "percentage", "technical", "general"]

Return ONLY valid JSON array, no other text.

TEXT TO ANALYZE:
${text.slice(0, 8000)}`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
      },
    });

    let claims: Array<{ id: string; text: string; type: string }> = [];
    try {
      const rawText = response.text ?? "[]";
      const parsed = JSON.parse(rawText);
      claims = Array.isArray(parsed) ? parsed : [];
    } catch {
      claims = [];
    }

    // Limit to 20 claims for performance
    claims = claims.slice(0, 20);

    res.json({ sessionId, claims, totalClaims: claims.length });
  } catch (err) {
    req.log.error({ err }, "Claim extraction failed");
    res.status(400).json({ error: "Failed to extract claims" });
  }
});

// POST /api/factcheck/verify
router.post("/factcheck/verify", async (req, res) => {
  const parsed = VerifyClaimsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { sessionId, claims } = parsed.data;
  const tavilyApiKey = process.env.TAVILY_API_KEY;

  try {
    const results = await batchProcess(
      claims,
      async (claim) => {
        // Search with Tavily if key is available
        let searchResults: Array<{ title: string; url: string; content: string }> = [];

        if (tavilyApiKey) {
          try {
            const tavilyRes = await fetch("https://api.tavily.com/search", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                api_key: tavilyApiKey,
                query: claim.text,
                search_depth: "basic",
                max_results: 3,
              }),
            });
            if (tavilyRes.ok) {
              const tavilyData = await tavilyRes.json() as { results?: Array<{title: string; url: string; content: string}> };
              searchResults = tavilyData.results ?? [];
            }
          } catch {
            // Proceed without search results
          }
        }

        const searchContext = searchResults.length > 0
          ? searchResults.map((r) => `Source: ${r.title}\nURL: ${r.url}\nContent: ${r.content}`).join("\n\n")
          : "No live web search results available.";

        const prompt = `You are a fact-checker. Evaluate this claim against the web search results provided.

CLAIM: "${claim.text}"
CLAIM TYPE: ${claim.type}

WEB SEARCH RESULTS:
${searchContext}

Based on the evidence, evaluate the claim and respond ONLY with valid JSON in this exact format:
{
  "status": "VERIFIED" | "INACCURATE" | "FALSE",
  "confidence": <number between 0 and 1>,
  "explanation": "<brief explanation of your verdict>",
  "correctedFact": "<corrected version if INACCURATE or FALSE, or null if VERIFIED>",
  "sourceUrl": "<most relevant URL from search results, or null>",
  "sourceTitle": "<title of that source, or null>"
}

Rules:
- VERIFIED: claim is accurate based on evidence
- INACCURATE: claim has partial truth but contains errors
- FALSE: claim is factually incorrect
- If search results are absent, base judgment on known facts and set confidence lower (0.4-0.6)`;

        const verifyResponse = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            responseMimeType: "application/json",
            maxOutputTokens: 8192,
          },
        });

        type VerifyResult = {
          status: "VERIFIED" | "INACCURATE" | "FALSE";
          confidence: number;
          explanation: string;
          correctedFact: string | null;
          sourceUrl: string | null;
          sourceTitle: string | null;
        };

        let verification: VerifyResult = {
          status: "INACCURATE",
          confidence: 0.5,
          explanation: "Unable to verify",
          correctedFact: null,
          sourceUrl: null,
          sourceTitle: null,
        };

        try {
          const raw = JSON.parse(verifyResponse.text ?? "{}") as VerifyResult;
          if (raw.status && ["VERIFIED", "INACCURATE", "FALSE"].includes(raw.status)) {
            verification = raw;
          }
        } catch {
          // Use defaults
        }

        return {
          id: claim.id,
          text: claim.text,
          type: claim.type,
          ...verification,
        };
      },
      { concurrency: 2, retries: 3 }
    );

    // Save to DB
    if (results.length > 0) {
      await db.delete(claimsTable).where(eq(claimsTable.sessionId, sessionId));
      await db.insert(claimsTable).values(
        results.map((r) => ({
          id: r.id,
          sessionId,
          text: r.text,
          type: r.type,
          status: r.status,
          confidence: r.confidence,
          explanation: r.explanation,
          correctedFact: r.correctedFact,
          sourceUrl: r.sourceUrl,
          sourceTitle: r.sourceTitle,
        }))
      );
    }

    const summary = {
      total: results.length,
      verified: results.filter((r) => r.status === "VERIFIED").length,
      inaccurate: results.filter((r) => r.status === "INACCURATE").length,
      false: results.filter((r) => r.status === "FALSE").length,
      averageConfidence:
        results.length > 0
          ? results.reduce((acc, r) => acc + r.confidence, 0) / results.length
          : 0,
    };

    res.json({ sessionId, results, summary });
  } catch (err) {
    req.log.error({ err }, "Claim verification failed");
    res.status(400).json({ error: "Failed to verify claims" });
  }
});

// POST /api/factcheck/report
router.post("/factcheck/report", async (req, res) => {
  const parsed = GenerateReportBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { filename, results, summary } = parsed.data;

  try {
    const doc = new PDFDocument({ margin: 40 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="truthlens-report-${Date.now()}.pdf"`
    );
    doc.pipe(res);

    // Title
    doc.fontSize(20).font("Helvetica-Bold").text("TruthLens AI - Fact Check Report", { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(12).font("Helvetica").text(`Document: ${filename}`, { align: "center" });
    doc.text(`Generated: ${new Date().toLocaleString()}`, { align: "center" });
    doc.moveDown();

    // Summary
    doc.fontSize(14).font("Helvetica-Bold").text("Summary");
    doc.fontSize(11).font("Helvetica");
    doc.text(`Total Claims: ${summary.total}`);
    doc.text(`Verified: ${summary.verified}`);
    doc.text(`Inaccurate: ${summary.inaccurate}`);
    doc.text(`False: ${summary.false ?? 0}`);
    doc.text(`Average Confidence: ${(summary.averageConfidence * 100).toFixed(1)}%`);
    doc.moveDown();

    // Claims
    doc.fontSize(14).font("Helvetica-Bold").text("Claim Details");
    doc.moveDown(0.5);

    results.forEach((claim, index) => {
      doc.fontSize(11).font("Helvetica-Bold").text(`${index + 1}. ${claim.text}`);
      doc.fontSize(10).font("Helvetica");
      doc.text(`Status: ${claim.status}  |  Confidence: ${(claim.confidence * 100).toFixed(0)}%`);
      doc.text(`Explanation: ${claim.explanation}`);
      if (claim.correctedFact) {
        doc.text(`Corrected: ${claim.correctedFact}`);
      }
      if (claim.sourceUrl) {
        doc.text(`Source: ${claim.sourceTitle ?? claim.sourceUrl}`);
        doc.text(`URL: ${claim.sourceUrl}`);
      }
      doc.moveDown(0.5);
    });

    doc.end();
  } catch (err) {
    req.log.error({ err }, "Report generation failed");
    if (!res.headersSent) {
      res.status(400).json({ error: "Failed to generate report" });
    }
  }
});

// GET /api/factcheck/sessions
router.get("/factcheck/sessions", async (req, res) => {
  try {
    const sessions = await db
      .select()
      .from(sessionsTable)
      .orderBy(desc(sessionsTable.createdAt))
      .limit(20);

    const sessionIds = sessions.map((s) => s.id);
    
    const claimCounts = await Promise.all(
      sessionIds.map(async (id) => {
        const claims = await db.select().from(claimsTable).where(eq(claimsTable.sessionId, id));
        return {
          sessionId: id,
          totalClaims: claims.length,
          verified: claims.filter((c) => c.status === "VERIFIED").length,
          inaccurate: claims.filter((c) => c.status === "INACCURATE").length,
          false: claims.filter((c) => c.status === "FALSE").length,
        };
      })
    );

    const countMap = new Map(claimCounts.map((c) => [c.sessionId, c]));

    const result = sessions.map((s) => {
      const counts = countMap.get(s.id);
      return {
        id: s.id,
        filename: s.filename,
        createdAt: s.createdAt.toISOString(),
        totalClaims: counts?.totalClaims ?? 0,
        verified: counts?.verified ?? 0,
        inaccurate: counts?.inaccurate ?? 0,
        false: counts?.false ?? 0,
      };
    });

    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Failed to list sessions");
    res.status(500).json({ error: "Failed to list sessions" });
  }
});

// GET /api/factcheck/sessions/:sessionId
router.get("/factcheck/sessions/:sessionId", async (req, res) => {
  const params = GetSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid session ID" });
    return;
  }

  try {
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId));

    if (!session) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    const claims = await db
      .select()
      .from(claimsTable)
      .where(eq(claimsTable.sessionId, params.data.sessionId));

    const results = claims.map((c) => ({
      id: c.id,
      text: c.text,
      type: c.type,
      status: c.status as "VERIFIED" | "INACCURATE" | "FALSE",
      confidence: c.confidence,
      explanation: c.explanation,
      correctedFact: c.correctedFact,
      sourceUrl: c.sourceUrl,
      sourceTitle: c.sourceTitle,
    }));

    const summary = {
      total: results.length,
      verified: results.filter((r) => r.status === "VERIFIED").length,
      inaccurate: results.filter((r) => r.status === "INACCURATE").length,
      false: results.filter((r) => r.status === "FALSE").length,
      averageConfidence:
        results.length > 0
          ? results.reduce((acc, r) => acc + r.confidence, 0) / results.length
          : 0,
    };

    res.json({
      id: session.id,
      filename: session.filename,
      text: session.text,
      createdAt: session.createdAt.toISOString(),
      results,
      summary,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get session");
    res.status(500).json({ error: "Failed to get session" });
  }
});

export default router;
