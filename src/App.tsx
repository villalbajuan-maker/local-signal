import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Rss, Play, CheckCircle, AlertCircle, Loader2,
  Zap, Table2, ArrowRight, Filter, Star,
  Database, Globe, SquareStack,
} from "lucide-react";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const AIRTABLE_EMBED_URL = "https://airtable.com/embed/appClP9InMjQHXWdM/shrCELJEDkI8q4qD4?layout=card";
const HAS_PIPELINE_CONFIG = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

type RunStatus = "idle" | "running" | "completed" | "error";

const PIPELINE_STAGES = [
  { id: "fetch",   icon: Globe,       label: "Sources" },
  { id: "ingest",  icon: Database,    label: "Extraction" },
  { id: "filter",  icon: Filter,      label: "AI Processing" },
  { id: "rank",    icon: Star,        label: "Curation" },
  { id: "ai",      icon: Zap,         label: "Editorial" },
  { id: "send",    icon: SquareStack, label: "Airtable" },
];

const STAGE_LOGS: Record<string, string[]> = {
  fetch: [
    "[fetch] Connecting to RSS feeds...",
    "[fetch] lebtown.com → 28 items",
    "[fetch] ldnews.com → 30 items",
    "[fetch] pennlive.com → 30 items",
    "[fetch] abc27.com → 25 items",
    "[fetch] fox43.com → 22 items",
    "[fetch] pa.gov → 18 items",
    "[fetch] npr.org → 30 items",
    "[fetch] Total merged: 183 items",
  ],
  ingest: [
    "[ingest] Parsing item titles and metadata...",
    "[ingest] Decoding HTML entities",
    "[ingest] Normalizing publication dates",
    "[ingest] Items ready for filtering: 183",
  ],
  filter: [
    "[filter] Applying geographic relevance rules...",
    "[filter] Strong local (Lebanon): 41 items",
    "[filter] Regional PA: 89 items",
    "[filter] Spillover (nearby counties): 22 items",
    "[filter] After geo filter: 152 items",
  ],
  rank: [
    "[rank] Scoring by locality tier + source priority...",
    "[rank] lebtown.com source bonus: +4",
    "[rank] ldnews.com source bonus: +4",
    "[rank] Deduplicating by URL and title...",
    "[rank] After deduplication: 138 items",
    "[rank] Sorted by relevance score DESC",
  ],
  ai: [
    "[editorial] Selecting balanced category distribution...",
    "[editorial] News: 10  Government: 8  Events: 8",
    "[editorial] Business: 6  Sports: 6",
    "[editorial] Tone check — hard ≤ 35%, soft ≥ 25%",
    "[editorial] Spillover cap: 8 / 38 max",
    "[editorial] Final candidates: 38 items",
    "[ai] Generating summaries and hooks via GPT-4o-mini...",
  ],
  send: [
    "[airtable] Checking for duplicates in existing records...",
    "[airtable] Sending new items...",
    "[airtable] Pipeline complete.",
  ],
};

// ── Color tokens ─────────────────────────────────────────────────────────────
const C = {
  bgPrimary:   "#0b1418",
  bgSecondary: "#0f1f24",
  bgTertiary:  "#132a30",
  textPrimary: "#e6f1f5",
  textSecondary:"#8aa3ad",
  accent:      "#2ee6a6",
  accentSoft:  "rgba(46,230,166,0.12)",
  border:      "rgba(255,255,255,0.06)",
};

function StatusPill({ status }: { status: RunStatus }) {
  const map: Record<RunStatus, { label: string; dotColor: string }> = {
    idle:      { label: "Ready",     dotColor: C.textSecondary },
    running:   { label: "Running",   dotColor: C.accent },
    completed: { label: "Completed", dotColor: C.accent },
    error:     { label: "Error",     dotColor: "#f87171" },
  };
  const { label, dotColor } = map[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
      style={{ background: C.bgTertiary, border: `1px solid ${C.border}`, color: C.textSecondary }}
    >
      <span
        className={status === "running" ? "animate-pulse" : ""}
        style={{ width: 6, height: 6, borderRadius: "50%", background: dotColor, display: "inline-block" }}
      />
      {label}
    </span>
  );
}

// ── Execution Modal ──────────────────────────────────────────────────────────

interface ExecutionModalProps {
  open: boolean;
  logs: string[];
  status: RunStatus;
  inserted: number;
  skipped: number;
  error: string;
  activeStage: string | null;
  completedStages: Set<string>;
}

function ExecutionModal({
  open, logs, status, inserted, skipped, error, activeStage, completedStages,
}: ExecutionModalProps) {
  const consoleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [logs]);

  if (!open) return null;

  const modalStatus = status === "running" ? "live"
    : status === "completed" ? "done"
    : status === "error" ? "error"
    : "idle";

  const statusColor =
    modalStatus === "live"  ? C.accent :
    modalStatus === "done"  ? C.accent :
    modalStatus === "error" ? "#f87171" :
    C.textSecondary;

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{ zIndex: 9999, backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", backgroundColor: "rgba(0,0,0,0.6)" }}
    >
      <div
        className="w-full max-w-xl rounded-2xl overflow-hidden"
        style={{ background: C.bgSecondary, border: `1px solid ${C.border}` }}
      >
        {/* Toolbar */}
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${C.border}` }}>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full" style={{ background: "rgba(248,113,113,0.5)" }} />
            <span className="w-3 h-3 rounded-full" style={{ background: "rgba(251,191,36,0.5)" }} />
            <span className="w-3 h-3 rounded-full" style={{ background: `rgba(46,230,166,0.5)` }} />
          </div>
          <span className="text-xs font-mono" style={{ color: C.textSecondary }}>content-pipeline · edge function</span>
          <span className="text-xs font-mono" style={{ color: statusColor }}>
            {modalStatus === "live" && (
              <span className="flex items-center gap-1">
                <Loader2 size={10} className="animate-spin" /> live
              </span>
            )}
            {modalStatus === "done"  && "done"}
            {modalStatus === "error" && "error"}
            {modalStatus === "idle"  && "idle"}
          </span>
        </div>

        {/* Pipeline stage strip */}
        <div className="px-4 py-3 flex items-center gap-1 flex-wrap" style={{ borderBottom: `1px solid ${C.border}` }}>
          {PIPELINE_STAGES.map((stage, i) => {
            const Icon = stage.icon;
            const isDone   = completedStages.has(stage.id);
            const isActive = activeStage === stage.id;
            const stageBg    = isDone ? C.accentSoft : isActive ? C.accentSoft : "transparent";
            const stageBorder= isDone ? `rgba(46,230,166,0.3)` : isActive ? `rgba(46,230,166,0.4)` : C.border;
            const stageColor = isDone ? C.accent : isActive ? C.accent : C.textSecondary;
            return (
              <div key={stage.id} className="flex items-center gap-1">
                <div
                  className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-medium transition-all duration-300"
                  style={{ background: stageBg, border: `1px solid ${stageBorder}`, color: stageColor }}
                >
                  {isDone
                    ? <CheckCircle size={10} style={{ color: C.accent }} />
                    : isActive
                    ? <Loader2 size={10} className="animate-spin" style={{ color: C.accent }} />
                    : <Icon size={10} />}
                  <span>{stage.label}</span>
                </div>
                {i < PIPELINE_STAGES.length - 1 && (
                  <ArrowRight size={10} style={{ color: isDone ? C.accent : C.border }} />
                )}
              </div>
            );
          })}
        </div>

        {/* Log output */}
        <div
          ref={consoleRef}
          className="h-60 overflow-y-auto px-5 py-4 space-y-1 scroll-smooth"
          style={{ scrollbarWidth: "thin", scrollbarColor: `${C.bgTertiary} transparent` }}
        >
          {logs.length === 0 && (
            <p className="text-xs font-mono select-none" style={{ color: C.textSecondary }}>$ initializing…</p>
          )}
          {logs.map((line, i) => {
            const isError = line.startsWith("[error]");
            const isDone  = line.startsWith("[done]");
            const isStage = /^\[(fetch|ingest|filter|rank|editorial|ai|airtable)\]/.test(line);
            const lineColor = isError ? "#f87171" : isDone ? C.accent : isStage ? C.textPrimary : C.textSecondary;
            return (
              <p key={i} className="text-xs font-mono leading-relaxed" style={{ color: lineColor }}>
                {line}
              </p>
            );
          })}
          {status === "running" && (
            <p className="text-xs font-mono flex items-center gap-1.5" style={{ color: C.accent }}>
              <Loader2 size={10} className="animate-spin shrink-0" />
              <span className="animate-pulse">processing…</span>
            </p>
          )}
        </div>

        {/* Footer */}
        {status === "error" && error && (
          <div className="px-5 py-3 flex items-start gap-2" style={{ borderTop: `1px solid rgba(248,113,113,0.2)`, background: "rgba(248,113,113,0.06)" }}>
            <AlertCircle size={13} className="mt-0.5 shrink-0" style={{ color: "#f87171" }} />
            <p className="text-xs font-mono leading-relaxed" style={{ color: "#f87171" }}>{error}</p>
          </div>
        )}
        {status === "completed" && (
          <div className="px-5 py-3 flex items-center justify-between gap-2" style={{ borderTop: `1px solid rgba(46,230,166,0.2)`, background: C.accentSoft }}>
            <div className="flex items-center gap-2">
              <CheckCircle size={13} className="shrink-0" style={{ color: C.accent }} />
              <p className="text-xs font-mono" style={{ color: C.accent }}>
                [SUCCESS] Pipeline complete · {inserted} item{inserted !== 1 ? "s" : ""} inserted
                {skipped > 0 ? ` · ${skipped} duplicate${skipped !== 1 ? "s" : ""} skipped` : ""}
              </p>
            </div>
            <Loader2 size={11} className="animate-spin shrink-0" style={{ color: C.textSecondary }} />
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

// ── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [inserted, setInserted] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState("");
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [completedStages, setCompletedStages] = useState<Set<string>>(new Set());
  const [logs, setLogs] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const airtableRef = useRef<HTMLElement>(null);

  async function runPipeline() {
    if (status === "running") return;

    setStatus("running");
    setInserted(0);
    setError("");
    setSkipped(0);
    setLogs([]);
    setActiveStage(null);
    setCompletedStages(new Set());
    setModalOpen(true);

    const addLog = (line: string) => setLogs((prev) => [...prev, line]);

    const advanceStage = async (stageId: string, extraDelayMs = 0) => {
      setActiveStage(stageId);
      const lines = STAGE_LOGS[stageId] ?? [];
      for (const line of lines) {
        await delay(120 + Math.random() * 120);
        addLog(line);
      }
      if (extraDelayMs) await delay(extraDelayMs);
      setCompletedStages((prev) => new Set([...prev, stageId]));
    };

    const pipelineRequest = HAS_PIPELINE_CONFIG
      ? fetch(`${SUPABASE_URL}/functions/v1/content-pipeline`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          },
        })
      : demoPipelineResponse();

    try {
      if (!HAS_PIPELINE_CONFIG) {
        addLog("[demo] Supabase env vars not found; running portfolio demo mode.");
      }

      await advanceStage("fetch", 200);
      await advanceStage("ingest", 200);
      await advanceStage("filter", 200);
      await advanceStage("rank", 200);
      await advanceStage("ai", 400);

      const res = await pipelineRequest;
      const data = await res.json();
      if (!data.success) throw new Error(data.error ?? "Pipeline failed");

      await advanceStage("send", 200);

      const count = data.items?.length ?? 0;
      const skip  = data.skipped ?? 0;
      addLog(`[done] Inserted: ${count}  Skipped (duplicates): ${skip}`);

      setInserted(count);
      setSkipped(skip);
      setActiveStage(null);
      setStatus("completed");

      await delay(1800);
      setModalOpen(false);
      await delay(300);
      airtableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      addLog(`[error] ${msg}`);
      setError(msg);
      setActiveStage(null);
      setStatus("error");

      await delay(3000);
      setModalOpen(false);
    }
  }

  return (
    <div className="min-h-screen" style={{ background: C.bgPrimary }}>

      <ExecutionModal
        open={modalOpen}
        logs={logs}
        status={status}
        inserted={inserted}
        skipped={skipped}
        error={error}
        activeStage={activeStage}
        completedStages={completedStages}
      />

      {/* ── Sticky Header ── */}
      <header
        className="sticky top-0 z-40"
        style={{ background: C.bgSecondary, borderBottom: `1px solid ${C.border}` }}
      >
        <div className="max-w-5xl mx-auto px-6 h-12 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="w-6 h-6 rounded flex items-center justify-center"
              style={{ background: C.accentSoft, border: `1px solid rgba(46,230,166,0.25)` }}
            >
              <Rss size={11} style={{ color: C.accent }} />
            </div>
            <span className="text-sm font-semibold tracking-tight" style={{ color: C.textPrimary }}>LocalSignal</span>
          </div>

          <div className="flex items-center gap-3">
            <StatusPill status={status} />
            <button
              onClick={runPipeline}
              disabled={status === "running"}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all active:scale-95"
              style={status === "running"
                ? { background: C.bgTertiary, color: C.textSecondary, cursor: "not-allowed", border: `1px solid ${C.border}` }
                : { background: C.accent, color: C.bgPrimary, border: "none" }
              }
            >
              {status === "running"
                ? <><Loader2 size={12} className="animate-spin" /> Running…</>
                : <><Play size={12} /> Run Pipeline</>}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6">

        {/* ── Hero ── */}
        <section className="pt-14 pb-12" style={{ borderBottom: `1px solid ${C.border}` }}>
          <h1 className="text-2xl font-semibold tracking-tight mb-2" style={{ color: C.textPrimary }}>
            Local Content, Without the Noise
          </h1>
          <p className="text-sm max-w-lg leading-relaxed" style={{ color: C.textSecondary }}>
            Automatically sourced, filtered, and prepared for editorial use.
          </p>
          <p className="text-sm max-w-lg leading-relaxed mt-3" style={{ color: C.textSecondary }}>
            This pipeline gathers high-volume local signals, removes what doesn't matter, and surfaces what does—structured, summarized, and ready for review. No manual curation, no clutter—just clean, usable content delivered into your workflow.
          </p>
        </section>

        {/* ── System Flow ── */}
        <section className="py-10" style={{ borderBottom: `1px solid ${C.border}` }}>
          <p className="text-[11px] font-semibold uppercase tracking-widest mb-6" style={{ color: C.textSecondary }}>
            Pipeline
          </p>
          <div className="flex items-center flex-wrap gap-0">
            {PIPELINE_STAGES.map((stage, i) => {
              const Icon = stage.icon;
              const isDone   = completedStages.has(stage.id);
              const isActive = activeStage === stage.id;
              const bg     = isDone || isActive ? C.accentSoft : "transparent";
              const border = isDone ? "rgba(46,230,166,0.3)" : isActive ? "rgba(46,230,166,0.4)" : C.border;
              const color  = isDone || isActive ? C.accent : C.textSecondary;
              return (
                <div key={stage.id} className="flex items-center">
                  <div
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-300"
                    style={{ background: bg, border: `1px solid ${border}`, color }}
                  >
                    {isDone
                      ? <CheckCircle size={11} style={{ color: C.accent }} />
                      : isActive
                      ? <Loader2 size={11} className="animate-spin" style={{ color: C.accent }} />
                      : <Icon size={11} />}
                    <span>{stage.label}</span>
                  </div>
                  {i < PIPELINE_STAGES.length - 1 && (
                    <ArrowRight
                      size={12}
                      className="mx-2 shrink-0"
                      style={{ color: isDone ? "rgba(46,230,166,0.4)" : C.border }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Live Output ── */}
        <section ref={airtableRef} className="pt-10 pb-16">
          <div className="flex items-center justify-between mb-6">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest mb-1" style={{ color: C.textSecondary }}>
                Live Output
              </p>
              <p className="text-sm" style={{ color: C.textSecondary }}>
                Categorized, summarized items staged for editorial review.
              </p>
            </div>
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full shrink-0"
              style={{ background: C.accentSoft, border: `1px solid rgba(46,230,166,0.25)` }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: C.accent }} />
              <span className="text-xs font-medium" style={{ color: C.accent }}>Live</span>
            </div>
          </div>

          <div
            className="rounded-xl overflow-hidden"
            style={{ background: C.bgSecondary, border: `1px solid ${C.border}` }}
          >
            {/* Chrome bar */}
            <div
              className="flex items-center justify-between px-4 py-2.5"
              style={{ borderBottom: `1px solid ${C.border}`, background: C.bgTertiary }}
            >
              <div className="flex items-center gap-2">
                <div
                  className="w-5 h-5 rounded flex items-center justify-center"
                  style={{ background: "#fcb400" }}
                >
                  <Table2 size={10} className="text-white" />
                </div>
                <span className="text-xs font-medium" style={{ color: C.textPrimary }}>Content Review</span>
                <span className="text-[10px]" style={{ color: C.textSecondary }}>· LocalSignal</span>
              </div>
              <a
                href="https://airtable.com/appClP9InMjQHXWdM/shrCELJEDkI8q4qD4?layout=card"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] font-medium transition-colors"
                style={{ color: C.accent }}
              >
                Open in Airtable →
              </a>
            </div>

            <iframe
              className="airtable-embed block w-full"
              src={AIRTABLE_EMBED_URL}
              frameBorder={0}
              width="100%"
              height="600"
              style={{ background: "transparent" }}
              title="LocalSignal — Content Review (Airtable)"
            />
          </div>
        </section>

      </main>
    </div>
  );
}

function delay(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function demoPipelineResponse() {
  return delay(1800).then(
    () =>
      new Response(
        JSON.stringify({
          success: true,
          skipped: 4,
          items: Array.from({ length: 34 }, (_, index) => ({
            title: `Demo article ${index + 1}`,
          })),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
  );
}
