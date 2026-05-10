import { pgTable, text, integer, real, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const sessionsTable = pgTable("factcheck_sessions", {
  id: text("id").primaryKey(),
  filename: text("filename").notNull(),
  text: text("text").notNull(),
  pageCount: integer("page_count").notNull().default(1),
  wordCount: integer("word_count").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const claimsTable = pgTable("factcheck_claims", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => sessionsTable.id),
  text: text("text").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull(),
  confidence: real("confidence").notNull().default(0),
  explanation: text("explanation").notNull().default(""),
  correctedFact: text("corrected_fact"),
  sourceUrl: text("source_url"),
  sourceTitle: text("source_title"),
});

export const insertSessionSchema = createInsertSchema(sessionsTable);
export const insertClaimSchema = createInsertSchema(claimsTable);

export type Session = typeof sessionsTable.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type FactClaim = typeof claimsTable.$inferSelect;
export type InsertFactClaim = z.infer<typeof insertClaimSchema>;
