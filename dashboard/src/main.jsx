import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Bot,
  CalendarDays,
  Check,
  CircleCheck,
  CircleX,
  Copy,
  Cpu,
  FolderGit2,
  History,
  LayoutDashboard,
  Library,
  MessagesSquare,
  Database,
  FlaskConical,
  Moon,
  RefreshCw,
  Search,
  Settings2,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { ChatView } from "./chat.jsx";
import { DocsView } from "./docs.jsx";
import { LibraryView } from "./library.jsx";
import { SavingsChartCard } from "./savings-chart.jsx";
import "./style.css";

const AGENT_META = {
  codex: { label: "Codex", cli: "codex" },
  claude: { label: "Claude Code", cli: "claude" },
  agy: { label: "Antigravity", cli: "agy" },
};
const ALL_AGENTS = ["codex", "claude", "agy"];
// Where a model shown for a job size comes from when orch.config.json names none.
const FALLBACK_FROM = { codex: "from Codex config.toml", agy: "picked in Antigravity" };
const COMMANDS = ["build", "design", "review", "secure"];
const COMMAND_BADGE_VARIANT = {
  build: "default",
  design: "info",
  review: "secondary",
  secure: "warning",
};
const COMMAND_BADGE_CLASS = {
  build: "border-border bg-accent text-accent-foreground",
  design: "border-info bg-info text-info-foreground",
  review: "border-border bg-secondary text-secondary-foreground",
  secure: "border-warning bg-warning text-warning-foreground",
};

const number = new Intl.NumberFormat();
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const clock = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function formatCost(value) {
  return value === null || value === undefined ? "—" : usd.format(value);
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0));
  if (total < 60) return `${number.format(total)}s`;
  if (total < 3600) {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return secs ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  return mins ? `${hours}h ${mins}m` : `${hours}h`;
}

function formatUtcTimestamp(iso) {
  return iso
    .replace("T", " ")
    .replace(/\.\d+Z$/, "")
    .replace("Z", "");
}

function pct(part, whole) {
  return whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0;
}

function splitTokens(row) {
  const cached = Math.min(row.input, row.cached);
  const uncached = Math.max(0, row.input - cached);
  return { uncached, cached, output: row.output };
}

function useTheme() {
  const [theme, setTheme] = useState(() => {
    let saved = null;
    try {
      saved = window.localStorage.getItem("orch-dashboard-theme");
    } catch {}
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return undefined;
    const onChange = (event) => {
      try {
        if (window.localStorage.getItem("orch-dashboard-theme")) return;
      } catch {}
      setTheme(event.matches ? "dark" : "light");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const toggle = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("orch-dashboard-theme", next);
      } catch {}
      return next;
    });
  }, []);

  return [theme, toggle];
}

function LoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="space-y-6"
    >
      <span className="sr-only">Loading local token usage telemetry…</span>
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="space-y-3 border-b border-border p-5 last:border-b-0 sm:odd:border-r sm:[&:nth-child(n+3)]:border-b-0 lg:border-r lg:border-b-0 lg:last:border-r-0"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-64" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-14 w-full" />
          </CardContent>
        </Card>
        <Card className="xl:col-span-5">
          <CardHeader>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-56" />
          </CardHeader>
          <CardContent className="space-y-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-2 w-full" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-36" />
        </CardHeader>
        <CardContent className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function EmptyRunsState({ onRefresh, isRefreshing, scope }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const sampleCommand = 'orch build "describe your task"';

  async function copySample() {
    try {
      await navigator.clipboard.writeText(sampleCommand);
      setCopyFailed(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Terminal aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>No recorded runs yet</EmptyTitle>
        <EmptyDescription>
          {scope === "all" ? (
            <>
              Runs from every repository are collected in{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                ~/.orch/usage/
              </code>{" "}
              from now on. Run orch in any repository and it shows up here.
            </>
          ) : (
            <>
              Run{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                orch build
              </code>
              ,{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                design
              </code>
              ,{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                review
              </code>
              , or{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                secure
              </code>{" "}
              in this repository. Each session checkpoints per-call token counts
              to{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                .orch/runs/
              </code>
              .
            </>
          )}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-muted/60 py-1.5 pr-1.5 pl-3.5 text-left">
          <code className="min-w-0 font-mono text-xs break-all whitespace-pre-wrap text-foreground select-all sm:text-sm">
            {sampleCommand}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copySample}
            aria-label="Copy example orch build command"
            className={`min-h-11 min-w-11 ${copied ? "border-success bg-success text-success-foreground" : ""}`}
          >
            {copied ? (
              <Check aria-hidden="true" />
            ) : (
              <Copy aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p role="status" className="text-xs text-muted-foreground">
          {copyFailed
            ? "Copying is blocked in this browser. Select the command above and copy it by hand."
            : ""}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            onClick={onRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw
              aria-hidden="true"
              className={isRefreshing ? "motion-safe:animate-spin" : ""}
            />
            Check again
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  );
}

// Cache reads are input the agent read back from its own prompt cache. Agents do this with or without orch, and
// the reads are still charged, at a reduced rate, so they are not orch's saving. orch's own saving needs the same
// task run without orch, which only the benchmark does (src/benchmark.js).
function CacheCard({ total, benchmark }) {
  const cached = Math.min(total.cached, total.input);
  const fresh = total.tokens - cached;
  const share = total.tokens ? Math.round((cached / total.tokens) * 100) : 0;
  return (
    <section aria-label="Tokens and the agents' cache" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Database aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Read from cache</p>
          <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
            {number.format(cached)}
            <span className="ml-2 text-base font-medium text-muted-foreground">{share}% of all tokens</span>
          </p>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        The agents read these back from their own prompt cache. They do that with or without orch, and cache reads are still charged at a reduced
        rate, so this is not orch's saving.
      </p>
      <dl className="grid grid-cols-1 gap-3 border-t border-border pt-4 text-sm md:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">All tokens</dt>
          <dd className="font-medium text-foreground tabular-nums">{number.format(total.tokens)} tokens</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">New tokens</dt>
          <dd className="font-medium text-foreground tabular-nums">{number.format(fresh)} tokens</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Read from cache</dt>
          <dd className="font-medium text-foreground tabular-nums">{number.format(cached)} tokens</dd>
        </div>
      </dl>
      <div className="flex items-start gap-3 rounded-lg border border-success bg-success/40 p-3 text-sm">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden="true" />
        {benchmark ? (
          <p className="text-foreground">
            <span className="font-semibold">orch's own saving, measured: </span>
            on {benchmark.tasks} task{benchmark.tasks === 1 ? "" : "s"} run both ways{benchmark.ranAt ? ` (${new Date(benchmark.ranAt).toLocaleDateString()})` : ""}, orch build used{" "}
            <span className="font-semibold text-success-foreground">{benchmark.fewer.tokens}% fewer tokens</span> than plain Codex ({number.format(benchmark.orch.tokens)} vs{" "}
            {number.format(benchmark.plain.tokens)}) and {benchmark.fewer.fresh}% fewer new tokens
            {benchmark.testsPass ? ", with the tests passing both ways." : ". Some runs failed their tests, so read this with care."}{" "}
            <span className="text-muted-foreground">Your runs above cannot show this: it needs the same task run without orch.</span>
          </p>
        ) : (
          <p className="text-foreground">
            <span className="font-semibold">orch's own saving</span> is measured by running the same tasks with and without it:{" "}
            <code className="font-mono text-xs">node bench/compare.js</code>. Your runs above cannot show it on their own.
          </p>
        )}
      </div>
    </section>
  );
}

function SummaryStrip({ data }) {
  const { total, runs } = data;
  const { uncached, cached, output } = splitTokens(total);
  const cacheShare = Math.round(pct(cached, total.input));
  const pricedRuns = runs.filter((r) => r.cost !== null).length;

  const commandSummary = useMemo(() => {
    const counts = new Map();
    for (const run of runs)
      counts.set(run.command, (counts.get(run.command) || 0) + 1);
    return COMMANDS.filter((cmd) => counts.has(cmd))
      .map((cmd) => `${number.format(counts.get(cmd))} ${cmd}`)
      .join(" · ");
  }, [runs]);

  const cellClass =
    "flex flex-col justify-between gap-3 border-b border-border p-5 last:border-b-0 sm:odd:border-r sm:[&:nth-child(n+3)]:border-b-0 sm:p-6 lg:border-r lg:border-b-0 lg:last:border-r-0";

  return (
    <section aria-label="Overall usage totals">
      <dl className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 lg:grid-cols-4">
        <div className={cellClass}>
          <div>
            <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Total tokens
            </dt>
            <dd className="mt-2 text-3xl font-semibold tracking-tight text-foreground tabular-nums">
              {number.format(total.tokens)}
            </dd>
          </div>
          <div className="space-y-2">
            <div
              className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`Token composition: ${number.format(uncached)} uncached input, ${number.format(cached)} cached input, ${number.format(output)} output`}
            >
              {total.tokens > 0 && (
                <>
                  <span
                    style={{ width: `${pct(uncached, total.tokens)}%` }}
                    className="bg-primary"
                  />
                  <span
                    style={{ width: `${pct(cached, total.tokens)}%` }}
                    className="bg-ring/70"
                  />
                  <span
                    style={{ width: `${pct(output, total.tokens)}%` }}
                    className="bg-foreground/30"
                  />
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              In {number.format(total.input)} ({cacheShare}% cached) · Out{" "}
              {number.format(total.output)}
            </p>
          </div>
        </div>

        <div className={cellClass}>
          <div>
            <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Reported cost
            </dt>
            <dd className="mt-2 text-3xl font-semibold tracking-tight text-foreground tabular-nums">
              {formatCost(total.cost)}
            </dd>
          </div>
          <p className="text-xs text-muted-foreground">
            {pricedRuns === 0
              ? "No CLI reported API prices in USD"
              : `Reported across ${number.format(pricedRuns)} of ${number.format(runs.length)} ${runs.length === 1 ? "run" : "runs"}`}
          </p>
        </div>

        <div className={cellClass}>
          <div>
            <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Recorded runs
            </dt>
            <dd className="mt-2 text-3xl font-semibold tracking-tight text-foreground tabular-nums">
              {number.format(runs.length)}
            </dd>
          </div>
          <p className="text-xs text-muted-foreground">
            {commandSummary || "No runs recorded"}
          </p>
        </div>

        <div className={cellClass}>
          <div>
            <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Agent calls
            </dt>
            <dd className="mt-2 text-3xl font-semibold tracking-tight text-foreground tabular-nums">
              {number.format(total.calls)}
            </dd>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatDuration(total.seconds)} cumulative agent time
          </p>
        </div>
      </dl>

      <p className="mt-3 max-w-3xl text-xs leading-relaxed text-muted-foreground">
        Cached tokens are already included in input. Reported costs sum
        API-equivalent USD returned by agent CLIs; a dash (—) means no price was
        reported for that call or bucket.
      </p>
    </section>
  );
}

function UsageOverTimeCard({ days, className = "" }) {
  const chartDays = useMemo(() => days.slice(-10), [days]);
  const [selectedName, setSelectedName] = useState(null);
  const activeDay = useMemo(
    () =>
      days.find((d) => d.name === selectedName) ||
      days[days.length - 1] ||
      null,
    [days, selectedName],
  );
  const maxTokens = useMemo(
    () => Math.max(1, ...chartDays.map((d) => d.tokens)),
    [chartDays],
  );

  return (
    <Card className={className}>
      <Tabs defaultValue="chart" className="flex h-full flex-col gap-0">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle>Usage over time</CardTitle>
            <CardDescription>
              Grouped by run start date in UTC
              {days.length > 5
                ? ` · latest ${Math.min(10, days.length)} of ${number.format(days.length)} days in chart (5 on narrow screens)`
                : ""}
            </CardDescription>
          </div>
          <TabsList aria-label="Usage over time view">
            <TabsTab value="chart" className="min-h-11 px-3">
              Chart
            </TabsTab>
            <TabsTab value="table" className="min-h-11 px-3">
              Daily table
            </TabsTab>
          </TabsList>
        </CardHeader>

        <CardContent className="flex-1 pt-0">
          <TabsPanel value="chart" className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-2.5 rounded-xs bg-primary"
                  aria-hidden="true"
                />
                Uncached input
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-2.5 rounded-xs bg-ring/70"
                  aria-hidden="true"
                />
                Cached input
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-2.5 rounded-xs bg-foreground/30"
                  aria-hidden="true"
                />
                Output
              </span>
            </div>

            <div
              role="group"
              aria-label="Daily token volume by UTC date"
              className="flex items-end gap-1 rounded-lg border border-border bg-muted/30 px-2 pt-5 pb-2 sm:gap-2 sm:px-4"
            >
              {chartDays.map((day, idx) => {
                const isSelected = activeDay?.name === day.name;
                const { uncached, cached, output } = splitTokens(day);
                const heightPct =
                  day.tokens > 0 ? Math.max(6, pct(day.tokens, maxTokens)) : 0;
                const hideOnPhone = idx < chartDays.length - 5;
                return (
                  <button
                    key={day.name}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${day.name} UTC: ${number.format(day.tokens)} tokens across ${number.format(day.calls)} calls`}
                    onClick={() => setSelectedName(day.name)}
                    onMouseEnter={() => setSelectedName(day.name)}
                    onFocus={() => setSelectedName(day.name)}
                    className={`group min-h-11 min-w-11 flex-1 max-w-14 cursor-pointer flex-col items-center justify-end gap-2 rounded-md px-0.5 py-1.5 outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
                      hideOnPhone ? "hidden lg:flex" : "flex"
                    } ${isSelected ? "bg-accent/70" : "hover:bg-accent/40"}`}
                  >
                    <span className="flex h-32 w-full items-end justify-center px-0.5">
                      {day.tokens > 0 ? (
                        <span
                          style={{ height: `${heightPct}%` }}
                          className={`flex w-full max-w-8 flex-col justify-end overflow-hidden rounded-t-sm transition-opacity duration-150 ${
                            isSelected
                              ? "ring-1 ring-ring"
                              : "opacity-85 group-hover:opacity-100"
                          }`}
                        >
                          <span
                            style={{ height: `${pct(output, day.tokens)}%` }}
                            className="bg-foreground/35"
                          />
                          <span
                            style={{ height: `${pct(cached, day.tokens)}%` }}
                            className="bg-ring/75"
                          />
                          <span
                            style={{ height: `${pct(uncached, day.tokens)}%` }}
                            className="bg-primary"
                          />
                        </span>
                      ) : (
                        <span className="h-0.5 w-full max-w-8 rounded-full bg-border" />
                      )}
                    </span>
                    <span
                      className={`w-full truncate text-center font-mono text-[11px] tabular-nums ${
                        isSelected
                          ? "font-semibold text-accent-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {day.name.slice(5)}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeDay && (
              <div
                aria-live="polite"
                className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs sm:grid-cols-4"
              >
                <div>
                  <span className="text-muted-foreground">
                    Selected day (UTC)
                  </span>
                  <p className="mt-0.5 font-mono font-semibold text-foreground">
                    {activeDay.name}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Total tokens</span>
                  <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                    {number.format(activeDay.tokens)}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    In / Cached / Out
                  </span>
                  <p className="mt-0.5 font-medium text-foreground tabular-nums">
                    {number.format(activeDay.input)} /{" "}
                    {number.format(activeDay.cached)} /{" "}
                    {number.format(activeDay.output)}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    Calls · Time · Cost
                  </span>
                  <p className="mt-0.5 font-medium text-foreground tabular-nums">
                    {number.format(activeDay.calls)} ·{" "}
                    {formatDuration(activeDay.seconds)} ·{" "}
                    {formatCost(activeDay.cost)}
                  </p>
                </div>
              </div>
            )}
          </TabsPanel>

          <TabsPanel value="table">
            <MetricsTable
              ariaLabel="Usage over time by UTC day"
              label="Day (UTC)"
              rows={days}
              renderPrimary={(row) => (
                <span className="font-mono text-xs sm:text-sm">{row.name}</span>
              )}
            />
          </TabsPanel>
        </CardContent>
      </Tabs>
    </Card>
  );
}

function AgentsCard({ agents, totalTokens, className = "" }) {
  const rows = useMemo(() => {
    const byName = new Map(agents.map((a) => [a.name, a]));
    const active = agents.map((a) => ({ ...a, active: true }));
    const inactive = ALL_AGENTS.filter((name) => !byName.has(name)).map(
      (name) => ({
        name,
        calls: 0,
        input: 0,
        cached: 0,
        output: 0,
        seconds: 0,
        cost: null,
        tokens: 0,
        active: false,
      }),
    );
    return [...active, ...inactive];
  }, [agents]);

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Agent usage</CardTitle>
        <CardDescription>
          Token share and call volume across Codex, Claude Code, and Antigravity
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {rows.map((row) => {
          const meta = AGENT_META[row.name] || {
            label: row.name,
            cli: row.name,
          };
          const share = pct(row.tokens, totalTokens);
          const cachePct = Math.round(
            pct(Math.min(row.input, row.cached), row.input),
          );

          return (
            <div
              key={row.name}
              className={`rounded-lg border border-border p-3.5 transition-colors ${
                row.active ? "bg-background" : "bg-muted/35"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-semibold text-foreground">
                    {meta.label}
                  </span>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {meta.cli}
                  </code>
                </div>
                {row.active ? (
                  <span className="font-semibold text-foreground tabular-nums">
                    {number.format(row.tokens)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({Math.round(share)}%)
                    </span>
                  </span>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground">
                    0 calls
                  </Badge>
                )}
              </div>

              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                {row.tokens > 0 && (
                  <div
                    style={{ width: `${Math.max(2, share)}%` }}
                    className="h-full rounded-full bg-primary"
                  />
                )}
              </div>

              <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums sm:grid-cols-4">
                <div>
                  <dt className="inline">Calls: </dt>
                  <dd className="inline font-medium text-foreground">
                    {number.format(row.calls)}
                  </dd>
                </div>
                <div>
                  <dt className="inline">Cached: </dt>
                  <dd className="inline font-medium text-foreground">
                    {row.input > 0 ? `${cachePct}%` : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="inline">Time: </dt>
                  <dd className="inline font-medium text-foreground">
                    {formatDuration(row.seconds)}
                  </dd>
                </div>
                <div>
                  <dt className="inline">Cost: </dt>
                  <dd className="inline font-medium text-foreground">
                    {formatCost(row.cost)}
                  </dd>
                </div>
              </dl>
              {row.active && (
                <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
                  Input {number.format(row.input)} ({number.format(row.cached)}{" "}
                  cached) · Output {number.format(row.output)}
                </p>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function MetricsTable({ ariaLabel, label, rows, totalRow, renderPrimary }) {
  return (
    <Table aria-label={ariaLabel} className="tabular-nums">
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{label}</TableHead>
          <TableHead scope="col" className="hidden text-right xl:table-cell">
            Calls
          </TableHead>
          <TableHead scope="col" className="hidden text-right xl:table-cell">
            Input
          </TableHead>
          <TableHead scope="col" className="hidden text-right xl:table-cell">
            Cached
          </TableHead>
          <TableHead scope="col" className="hidden text-right xl:table-cell">
            Output
          </TableHead>
          <TableHead scope="col" className="text-right">
            Total tokens
          </TableHead>
          <TableHead scope="col" className="hidden text-right xl:table-cell">
            Seconds
          </TableHead>
          <TableHead scope="col" className="text-right">
            Reported cost
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const cachePct =
            row.input > 0
              ? Math.round(pct(Math.min(row.input, row.cached), row.input))
              : 0;
          return (
            <TableRow key={row.id ?? row.name}>
              <TableCell className="max-w-[12rem] font-medium sm:max-w-xs">
                <div className="min-w-0">{renderPrimary(row)}</div>
                <p className="mt-1 text-xs font-normal text-muted-foreground xl:hidden">
                  {number.format(row.calls)}{" "}
                  {row.calls === 1 ? "call" : "calls"} ·{" "}
                  {formatDuration(row.seconds)}
                  {row.input > 0 ? ` · ${cachePct}% cached` : ""}
                </p>
              </TableCell>
              <TableCell className="hidden text-right xl:table-cell">
                {number.format(row.calls)}
              </TableCell>
              <TableCell className="hidden text-right xl:table-cell">
                {number.format(row.input)}
              </TableCell>
              <TableCell className="hidden text-right text-muted-foreground xl:table-cell">
                {number.format(row.cached)}
              </TableCell>
              <TableCell className="hidden text-right xl:table-cell">
                {number.format(row.output)}
              </TableCell>
              <TableCell className="text-right font-semibold">
                <div>{number.format(row.tokens)}</div>
                <p className="mt-0.5 text-[11px] font-normal text-muted-foreground xl:hidden">
                  {number.format(row.input)} in · {number.format(row.output)}{" "}
                  out
                </p>
              </TableCell>
              <TableCell className="hidden text-right text-muted-foreground xl:table-cell">
                {number.format(row.seconds)}
              </TableCell>
              <TableCell className="text-right">
                {formatCost(row.cost)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
      {totalRow && rows.length > 1 && (
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell className="hidden text-right xl:table-cell">
              {number.format(totalRow.calls)}
            </TableCell>
            <TableCell className="hidden text-right xl:table-cell">
              {number.format(totalRow.input)}
            </TableCell>
            <TableCell className="hidden text-right xl:table-cell">
              {number.format(totalRow.cached)}
            </TableCell>
            <TableCell className="hidden text-right xl:table-cell">
              {number.format(totalRow.output)}
            </TableCell>
            <TableCell className="text-right font-semibold">
              {number.format(totalRow.tokens)}
            </TableCell>
            <TableCell className="hidden text-right xl:table-cell">
              {number.format(totalRow.seconds)}
            </TableCell>
            <TableCell className="text-right">
              {formatCost(totalRow.cost)}
            </TableCell>
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}

function ModelsCard({ models, total }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Models</CardTitle>
        <CardDescription>
          Per-call usage grouped by routed model. Default CLI configurations
          appear as{" "}
          <code className="font-mono text-xs text-foreground">
            &lt;agent&gt; default
          </code>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0 pb-2 sm:px-6 sm:pb-6">
        {models.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted-foreground sm:px-0">
            No model calls have finished in the recorded runs yet.
          </p>
        ) : (
          <MetricsTable
            ariaLabel="Usage by model"
            label="Model"
            rows={models}
            totalRow={total}
            renderPrimary={(row) => (
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all font-mono text-xs font-medium text-foreground sm:text-sm">
                  {row.name}
                </code>
                {total.tokens > 0 && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {Math.round(pct(row.tokens, total.tokens))}%
                  </span>
                )}
              </div>
            )}
          />
        )}
      </CardContent>
    </Card>
  );
}

function SortHead({
  label,
  field,
  sort,
  onSort,
  align = "left",
  className = "",
}) {
  const active = sort.field === field;
  const ariaSort = active
    ? sort.dir === "asc"
      ? "ascending"
      : "descending"
    : "none";
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <TableHead
      scope="col"
      aria-sort={ariaSort}
      className={`${align === "right" ? "text-right" : ""} ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${
          active ? "text-foreground" : "text-muted-foreground"
        } ${align === "right" ? "ml-auto justify-end" : ""}`}
      >
        <span>{label}</span>
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      </button>
    </TableHead>
  );
}

function RecentRunsCard({ runs, showProject }) {
  const searchId = useId();
  const tableId = useId();
  const [commandFilter, setCommandFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ field: "startedAt", dir: "desc" });

  const commandCounts = useMemo(() => {
    const counts = { all: runs.length };
    for (const cmd of COMMANDS) counts[cmd] = 0;
    for (const run of runs)
      counts[run.command] = (counts[run.command] || 0) + 1;
    return counts;
  }, [runs]);

  const toggleSort = useCallback((field) => {
    setSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === "desc" ? "asc" : "desc" }
        : { field, dir: "desc" },
    );
  }, []);

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = runs.filter((run) => {
      if (commandFilter !== "all" && run.command !== commandFilter)
        return false;
      if (!q) return true;
      return (
        run.command.toLowerCase().includes(q) ||
        run.id.toLowerCase().includes(q) ||
        run.project.toLowerCase().includes(q) ||
        run.startedAt.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sort.field === "startedAt") {
        cmp =
          Date.parse(a.startedAt) - Date.parse(b.startedAt) ||
          a.id.localeCompare(b.id);
      } else if (sort.field === "cost") {
        const av = a.cost ?? -1;
        const bv = b.cost ?? -1;
        cmp = av - bv;
      } else {
        cmp = a[sort.field] - b[sort.field];
      }
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [runs, commandFilter, query, sort]);

  const resetFilters = useCallback(() => {
    setCommandFilter("all");
    setQuery("");
  }, []);

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <CardTitle>Recent runs</CardTitle>
            <CardDescription aria-live="polite">
              {number.format(filteredRuns.length)} of{" "}
              {number.format(runs.length)} runs shown
            </CardDescription>
          </div>

          <div className="relative w-full lg:w-72">
            <label htmlFor={searchId} className="sr-only">
              Filter runs by command, project, timestamp, or run folder ID
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                showProject
                  ? "Filter by project, date, ID…"
                  : "Filter by date, ID, or command…"
              }
              className="min-h-11 w-full rounded-lg border border-input bg-background pr-11 pl-10 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search filter"
                className="absolute top-1/2 right-0 inline-flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label="Show runs of one orch command"
          className="flex flex-wrap gap-1.5"
        >
          {["all", ...COMMANDS].map((cmd) => (
            <button
              key={cmd}
              type="button"
              aria-pressed={commandFilter === cmd}
              aria-controls={tableId}
              onClick={() => setCommandFilter(cmd)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                commandFilter === cmd
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-accent"
              }`}
            >
              {cmd === "all" ? "All" : cmd}
              <span
                className={`text-xs tabular-nums ${commandFilter === cmd ? "opacity-80" : "text-muted-foreground"}`}
              >
                {commandCounts[cmd]}
              </span>
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent id={tableId} className="px-0 pb-2 sm:px-6 sm:pb-6">
        {filteredRuns.length === 0 ? (
          <div className="px-5 pb-4 sm:px-0">
            <Empty className="py-10 sm:py-12">
              <EmptyHeader>
                <EmptyTitle>No runs match this filter</EmptyTitle>
                <EmptyDescription>
                  No recorded runs matched{" "}
                  {commandFilter !== "all"
                    ? `command "${commandFilter}"`
                    : "your search query"}
                  {query.trim() ? ` "${query.trim()}"` : ""}.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={resetFilters}
                >
                  Reset filters
                </Button>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <Table aria-label="Recent runs" className="tabular-nums">
            <TableHeader>
              <TableRow>
                <SortHead
                  label="Run · started (UTC)"
                  field="startedAt"
                  sort={sort}
                  onSort={toggleSort}
                />
                <SortHead
                  label="Calls"
                  field="calls"
                  sort={sort}
                  onSort={toggleSort}
                  align="right"
                  className="hidden xl:table-cell"
                />
                <TableHead
                  scope="col"
                  className="hidden text-right xl:table-cell"
                >
                  Input
                </TableHead>
                <TableHead
                  scope="col"
                  className="hidden text-right xl:table-cell"
                >
                  Cached
                </TableHead>
                <TableHead
                  scope="col"
                  className="hidden text-right xl:table-cell"
                >
                  Output
                </TableHead>
                <SortHead
                  label="Total tokens"
                  field="tokens"
                  sort={sort}
                  onSort={toggleSort}
                  align="right"
                />
                <SortHead
                  label="Seconds"
                  field="seconds"
                  sort={sort}
                  onSort={toggleSort}
                  align="right"
                  className="hidden xl:table-cell"
                />
                <SortHead
                  label="Reported cost"
                  field="cost"
                  sort={sort}
                  onSort={toggleSort}
                  align="right"
                />
                <SortHead
                  label="From cache"
                  field="cached"
                  sort={sort}
                  onSort={toggleSort}
                  align="right"
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRuns.map((run) => {
                const cachePct =
                  run.input > 0
                    ? Math.round(
                        pct(Math.min(run.input, run.cached), run.input),
                      )
                    : 0;
                return (
                  <TableRow key={run.id}>
                    <TableCell className="max-w-[13rem] sm:max-w-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            COMMAND_BADGE_VARIANT[run.command] || "outline"
                          }
                          className={COMMAND_BADGE_CLASS[run.command] || ""}
                        >
                          {run.command}
                        </Badge>
                        <time
                          dateTime={run.startedAt}
                          title={`Run folder: ${run.id}`}
                          className="font-mono text-xs font-medium text-foreground sm:text-sm"
                        >
                          {formatUtcTimestamp(run.startedAt)}
                        </time>
                      </div>
                      {showProject && (
                        <p
                          className="mt-1 flex items-center gap-1.5 text-xs font-medium text-foreground"
                          title={run.projectPath}
                        >
                          <FolderGit2
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="truncate">{run.project}</span>
                        </p>
                      )}
                      <p
                        className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
                        title={run.id}
                      >
                        {run.id}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground xl:hidden">
                        {number.format(run.calls)}{" "}
                        {run.calls === 1 ? "call" : "calls"} ·{" "}
                        {formatDuration(run.seconds)}
                        {run.input > 0 ? ` · ${cachePct}% cached` : ""}
                      </p>
                    </TableCell>
                    <TableCell className="hidden text-right xl:table-cell">
                      {number.format(run.calls)}
                    </TableCell>
                    <TableCell className="hidden text-right xl:table-cell">
                      {number.format(run.input)}
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground xl:table-cell">
                      {number.format(run.cached)}
                    </TableCell>
                    <TableCell className="hidden text-right xl:table-cell">
                      {number.format(run.output)}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      <div>{number.format(run.tokens)}</div>
                      <p className="mt-0.5 text-[11px] font-normal text-muted-foreground xl:hidden">
                        {number.format(run.input)} in ·{" "}
                        {number.format(run.output)} out
                      </p>
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground xl:table-cell">
                      {number.format(run.seconds)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCost(run.cost)}
                    </TableCell>
                    <TableCell className="text-right">
                      {number.format(Math.min(run.cached, run.input))}
                      {run.tokens > 0 && (
                        <span className="block text-[11px] font-normal text-muted-foreground">
                          {Math.round((Math.min(run.cached, run.input) / run.tokens) * 100)}% of its tokens
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {runs.length > 0 && (
        <CardFooter className="justify-between gap-3 text-xs text-muted-foreground">
          <span>
            Sorted by {sort.field === "startedAt" ? "start time" : sort.field} (
            {sort.dir === "desc" ? "high to low" : "low to high"})
          </span>
          <span className="font-mono">
            {showProject ? "~/.orch/usage/*.json" : ".orch/runs/*/usage.json"}
          </span>
        </CardFooter>
      )}
    </Card>
  );
}

function ProjectsCard({ projects, total }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Projects</CardTitle>
        <CardDescription>
          Every repository orch has run in, by tokens used
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0 pb-2 sm:px-6 sm:pb-6">
        <Table aria-label="Usage by project" className="tabular-nums">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Project</TableHead>
              <TableHead
                scope="col"
                className="hidden text-right xl:table-cell"
              >
                Runs
              </TableHead>
              <TableHead
                scope="col"
                className="hidden text-right xl:table-cell"
              >
                Calls
              </TableHead>
              <TableHead scope="col" className="hidden xl:table-cell">
                Last run (UTC)
              </TableHead>
              <TableHead scope="col" className="text-right">
                Total tokens
              </TableHead>
              <TableHead scope="col" className="text-right">
                Reported cost
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((project) => (
              <TableRow key={project.path}>
                <TableCell className="max-w-[14rem] sm:max-w-sm">
                  <div className="flex items-center gap-2 font-medium text-foreground">
                    <FolderGit2
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate">{project.name}</span>
                    {total.tokens > 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {Math.round(pct(project.tokens, total.tokens))}%
                      </span>
                    )}
                  </div>
                  <p
                    className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
                    title={project.path}
                  >
                    {project.path}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground xl:hidden">
                    {number.format(project.runs)}{" "}
                    {project.runs === 1 ? "run" : "runs"} · last{" "}
                    {formatUtcTimestamp(project.lastRun)}
                  </p>
                </TableCell>
                <TableCell className="hidden text-right xl:table-cell">
                  {number.format(project.runs)}
                </TableCell>
                <TableCell className="hidden text-right xl:table-cell">
                  {number.format(project.calls)}
                </TableCell>
                <TableCell className="hidden font-mono text-xs xl:table-cell">
                  {formatUtcTimestamp(project.lastRun)}
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {number.format(project.tokens)}
                </TableCell>
                <TableCell className="text-right">
                  {formatCost(project.cost)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function AgentSetupCard({ setup }) {
  const [dismissedWarning, setDismissedWarning] = useState(null);
  if (!setup) return null;
  const warningKey = JSON.stringify([setup.repo?.path, setup.notes]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agent setup</CardTitle>
        <CardDescription>
          {setup.repo ? (
            <>
              Who does what in{" "}
              <span className="font-medium text-foreground">
                {setup.repo.name}
              </span>
              , and which model each job size gets. Same as{" "}
              <code className="font-mono text-xs text-foreground">
                orch doctor
              </code>
              .
            </>
          ) : (
            "Which agent CLIs are installed. Start the dashboard inside a repository to see the jobs each one does there."
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {setup.error && (
          <Alert
            variant="warning"
            className="border-warning bg-warning text-warning-foreground"
          >
            <AlertTriangle aria-hidden="true" />
            <AlertTitle>Could not read this repository's orch setup</AlertTitle>
            <AlertDescription>{setup.error}</AlertDescription>
          </Alert>
        )}
        {setup.single && (
          <Alert className="border-border bg-muted/40">
            <CircleCheck aria-hidden="true" />
            <AlertTitle>One agent does every job</AlertTitle>
            <AlertDescription>
              Only {AGENT_META[setup.agents.find((a) => a.installed)?.name]?.label || "one agent"} is installed, so it builds, reviews, designs and audits. Each job still gets the model
              its size calls for, and a review of its own work goes to a bigger model than the one that wrote it.
            </AlertDescription>
          </Alert>
        )}
        {setup.notes?.length > 0 && dismissedWarning !== warningKey && (
          <Alert variant="warning" className="border-warning bg-warning pr-14 text-warning-foreground">
            <AlertTriangle aria-hidden="true" />
            <AlertTitle>Some saved jobs moved to an installed agent</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {setup.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </AlertDescription>
            <Button type="button" variant="ghost" size="icon" aria-label="Dismiss job reassignment warning"
              className="absolute top-1 right-1 text-warning-foreground hover:bg-warning-foreground/10 hover:text-warning-foreground"
              onClick={() => setDismissedWarning(warningKey)}>
              <X aria-hidden="true" />
            </Button>
          </Alert>
        )}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {setup.agents.map((agent) => {
            const meta = AGENT_META[agent.name] || {
              label: agent.name,
              cli: agent.name,
            };
            return (
              <section
                key={agent.name}
                aria-label={meta.label}
                className={`flex flex-col gap-3 rounded-lg border border-border p-4 ${agent.installed ? "bg-background" : "bg-muted/35"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-semibold text-foreground">
                      {meta.label}
                    </span>
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {meta.cli}
                    </code>
                  </div>
                  {agent.installed ? (
                    <Badge
                      variant="success"
                      className="border-success bg-success text-success-foreground"
                    >
                      <CircleCheck aria-hidden="true" /> Installed
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">
                      <CircleX aria-hidden="true" /> Not found
                    </Badge>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Jobs
                  </h3>
                  {agent.roles.length ? (
                    <ul className="mt-1.5 space-y-1.5">
                      {agent.roles.map((r) => (
                        <li key={r.role} className="text-sm">
                          <span className="font-medium text-foreground capitalize">
                            {r.role}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {r.detail}
                          </span>
                          {r.size && (
                            <span className="block text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">Size:</span> {r.size}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      {setup.repo ? "No job in this repository" : "—"}
                    </p>
                  )}
                </div>

                <div className="mt-auto">
                  <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Model by job size
                  </h3>
                  <dl className="mt-1.5 divide-y divide-border rounded-md bg-muted/60 px-2.5 text-xs">
                    {agent.tiers.map((t) => (
                      <div
                        key={t.tier}
                        className="flex items-baseline justify-between gap-3 py-1.5"
                      >
                        <dt className="shrink-0 text-muted-foreground capitalize">
                          {t.tier}
                        </dt>
                        <dd className="min-w-0 text-right">
                          <span className="font-mono font-medium break-words text-foreground">
                            {t.model || t.fallback || "agent's own default"}
                          </span>
                          {(!t.model && t.fallback) || t.effort ? (
                            <span className="block text-muted-foreground">
                              {[!t.model && t.fallback ? (FALLBACK_FROM[agent.name] || "default") : null, t.effort ? `${t.effort} effort` : null]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          ) : null}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {agent.name === "claude" && setup.repo && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {setup.lean
                        ? "Runs lean: file tools only, no MCP servers or skills."
                        : "Runs with all its tools, MCP servers and skills."}
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        {setup.repo && !setup.error && (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Design style</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {setup.style || "Not chosen"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Design pass after build</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {setup.design ? "On" : "Off"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Checks</dt>
              <dd className="mt-0.5 font-mono font-medium break-all text-foreground">
                {setup.checks.length
                  ? setup.checks.join(" · ")
                  : "None configured"}
              </dd>
            </div>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

const SWITCH_SETTINGS = [
  {
    key: "design",
    label: "Design pass after build",
    detail: "When orch build changes interface files, the designer polishes them and the critic reviews the result.",
  },
  {
    key: "verify",
    label: "Always verify builds",
    detail: "A second agent reviews every build. Off: only large, risky or untested changes get reviewed.",
  },
  {
    key: "lean",
    label: "Lean Claude",
    detail: "Claude gets file tools only, without MCP servers or skills. Cheaper and faster; turn off if a job needs them.",
  },
];
const TIER_LABEL = { light: "Light jobs", standard: "Standard jobs", heavy: "Heavy jobs" };

function ConfigView({ repo, setup, onSetup }) {
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(null);
  const [status, setStatus] = useState({ kind: "idle", text: "" });
  const [models, setModels] = useState(null);

  const fetchConfig = useCallback(async () => {
    setLoadError(false);
    try {
      const r = await fetch("/api/config");
      if (!r.ok) throw new Error();
      const data = await r.json();
      setState(data);
      setModels(data.config?.models || null);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  async function save(change, what) {
    setSaving(what);
    try {
      const r = await fetch("/api/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || `The server answered ${r.status}.`);
      setState((s) => ({ ...s, config: body.config }));
      setModels(body.config.models);
      onSetup(body.setup);
      setStatus({ kind: "ok", text: "Saved to orch.config.json" });
    } catch (e) {
      setStatus({ kind: "error", text: `Not saved: ${e.message}` });
      setModels(state?.config?.models || null);
    } finally {
      setSaving(null);
    }
  }

  if (loadError)
    return (
      <Alert variant="destructive" className="border-destructive bg-destructive text-destructive-foreground">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>Could not load the settings</AlertTitle>
        <AlertDescription className="mt-1 flex flex-col items-start gap-3">
          <span>Check that orch dashboard is still running, and that orch.config.json is valid JSON.</span>
          <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={fetchConfig}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!state) return <LoadingSkeleton />;
  if (!state.available)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Settings2 aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Settings belong to a repository</EmptyTitle>
          <EmptyDescription>Start orch dashboard inside a repository to change its orch.config.json.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  const { config, styles, defaults } = state;
  const busy = saving !== null;
  const installedAgents = (setup?.agents || []).filter((agent) => agent.installed);
  const selectedAgents = installedAgents.map((agent) => agent.name).filter((name) => !config.agents || config.agents.includes(name));

  return (
    <>
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          Settings for <span className="font-medium text-foreground">{repo?.name}</span>, saved in{" "}
          <code className="font-mono text-xs text-foreground">orch.config.json</code>. Every change saves at once and
          applies to the next orch run.
        </p>
        <p
          role="status"
          className={`min-h-5 text-sm ${status.kind === "error" ? "text-destructive-foreground" : "text-muted-foreground"}`}
        >
          {status.kind === "ok" && <Check aria-hidden="true" className="mr-1 inline size-4" />}
          {status.text}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Agents</CardTitle>
          <CardDescription>Choose which installed agents can run jobs in this repository. Select one to give it every job.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <fieldset className="flex flex-wrap gap-3">
            <legend className="sr-only">Agents for this repository</legend>
            {installedAgents.map(({ name }) => {
              const checked = selectedAgents.includes(name);
              return (
                <label key={name} className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm has-checked:border-primary has-checked:bg-accent">
                  <input type="checkbox" checked={checked} disabled={busy || (checked && selectedAgents.length === 1)}
                    onChange={() => save({ agents: checked ? selectedAgents.filter((agent) => agent !== name) : [...selectedAgents, name] }, "agents")}
                    className="size-4 accent-[var(--primary)]" />
                  {AGENT_META[name]?.label || name}
                </label>
              );
            })}
            {!installedAgents.length && <p className="text-sm text-muted-foreground">Install an agent CLI to select it here.</p>}
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Workflow</CardTitle>
          <CardDescription>Turn steps of the orch loop on or off</CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border pt-0">
          {SWITCH_SETTINGS.map((s) => (
            <div key={s.key} className="flex items-start justify-between gap-6 py-4 first:pt-0 last:pb-0">
              <div className="space-y-1">
                <Label htmlFor={`setting-${s.key}`}>{s.label}</Label>
                <p id={`setting-${s.key}-detail`} className="text-xs text-muted-foreground">
                  {s.detail}
                </p>
              </div>
              <Switch
                id={`setting-${s.key}`}
                aria-describedby={`setting-${s.key}-detail`}
                checked={config[s.key]}
                disabled={busy}
                onCheckedChange={(value) => save({ [s.key]: value }, s.key)}
                className="mt-0.5"
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Design library</CardTitle>
          <CardDescription>The style and component library the designer agent works in</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <fieldset>
            <legend className="sr-only">Design library</legend>
            <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
              {[{ name: null, summary: "orch asks which style to use at the start of each design run." }, ...styles].map(
                (st) => {
                  const checked = config.style === st.name;
                  return (
                    <label
                      key={st.name ?? "ask"}
                      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                        checked ? "border-primary bg-accent" : "border-border hover:bg-accent/40"
                      } ${busy ? "cursor-not-allowed opacity-70" : ""}`}
                    >
                      <input
                        type="radio"
                        name="style"
                        className="mt-1 size-4 shrink-0 accent-[var(--primary)]"
                        checked={checked}
                        disabled={busy}
                        onChange={() => save({ style: st.name }, "style")}
                      />
                      <span>
                        <span className="block text-sm font-medium text-foreground">{st.name ?? "Ask each time"}</span>
                        <span className="block text-xs text-muted-foreground">{st.summary}</span>
                      </span>
                    </label>
                  );
                },
              )}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Models</CardTitle>
          <CardDescription>
            The model each agent gets for each job size. Leave a field empty to use the default shown in it. Saves when
            you leave the field or press Enter.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 pt-0">
          {Object.keys(models).map((agent) => {
            const meta = AGENT_META[agent] || { label: agent, cli: agent };
            return (
              <fieldset key={agent}>
                <legend className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  {meta.label}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                    {meta.cli}
                  </code>
                </legend>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {Object.keys(models[agent]).map((tier) => {
                    const id = `model-${agent}-${tier}`;
                    const fallback = defaults[agent]?.[tier];
                    const commit = () => {
                      if (models[agent][tier].trim() === config.models[agent][tier]) return;
                      save({ models: { [agent]: models[agent] } }, id);
                    };
                    return (
                      <div key={tier} className="space-y-1.5">
                        <Label htmlFor={id} className="text-xs text-muted-foreground">
                          {TIER_LABEL[tier] || tier}
                        </Label>
                        <input
                          id={id}
                          value={models[agent][tier]}
                          placeholder={fallback ? `${fallback} (default)` : `${meta.cli}'s own default`}
                          disabled={busy && saving !== id}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(e) =>
                            setModels((m) => ({ ...m, [agent]: { ...m[agent], [tier]: e.target.value } }))
                          }
                          onBlur={commit}
                          onKeyDown={(e) => e.key === "Enter" && commit()}
                          className="min-h-11 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                        />
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </CardContent>
      </Card>
    </>
  );
}

const VIEWS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "chat", label: "Chat", icon: MessagesSquare },
  { id: "activity", label: "Usage over time", icon: CalendarDays },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "models", label: "Models", icon: Cpu },
  { id: "runs", label: "Runs", icon: History },
  { id: "projects", label: "Projects", icon: FolderGit2, allOnly: true },
  { id: "config", label: "Configuration", icon: Settings2, repoOnly: true },
  { id: "library", label: "Library", icon: Library },
  { id: "docs", label: "How to use orch", icon: BookOpen },
];

function useView() {
  const read = () => {
    const id = window.location.hash.slice(1);
    return VIEWS.some((v) => v.id === id) ? id : "overview";
  };
  const [view, setView] = useState(read);
  useEffect(() => {
    const onHash = () => setView(read());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return view;
}

function AppSidebar({
  view,
  views,
  info,
  scope,
  onScope,
  theme,
  onTheme,
  onRefresh,
  isRefreshing,
  disabled,
  updatedAt,
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  const close = () => isMobile && setOpenMobile(false);
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="group/header relative flex min-h-8 items-center gap-2 px-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <img
            src="/logo.png"
            alt="orch"
            width="32"
            height="32"
            className="hidden size-8 shrink-0 rounded-lg transition-opacity group-data-[collapsible=icon]:block group-data-[collapsible=icon]:group-has-[:focus-visible]/header:opacity-0 group-data-[collapsible=icon]:group-hover/header:opacity-0"
          />
          <span className="truncate text-sm font-semibold text-sidebar-foreground group-data-[collapsible=icon]:hidden">
            orch
          </span>
          <SidebarTrigger
            aria-label={isMobile ? "Close the sidebar" : "Collapse or expand the sidebar"}
            title="Toggle sidebar (Ctrl+B)"
            className="ml-auto size-8 shrink-0 text-muted-foreground hover:text-foreground max-md:size-11 group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:inset-0 group-data-[collapsible=icon]:m-auto group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:group-hover/header:opacity-100 group-data-[collapsible=icon]:focus-visible:opacity-100"
          />
        </div>
        {info?.repo && (
          <div
            role="group"
            aria-label="Which runs to show"
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 group-data-[collapsible=icon]:hidden"
          >
            {[
              ["repo", info.repo.name],
              ["all", "All projects"],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={scope === id}
                onClick={() => onScope(id)}
                title={id === "repo" ? info.repo.path : "Every repository orch has run in"}
                className={`min-h-9 cursor-pointer truncate rounded-md px-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 ${
                  scope === id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Views</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {views.map((v) => (
                <SidebarMenuItem key={v.id}>
                  <SidebarMenuButton asChild isActive={view === v.id} tooltip={v.label} className="max-md:min-h-11">
                    <a href={`#${v.id}`} aria-current={view === v.id ? "page" : undefined} onClick={close}>
                      <v.icon aria-hidden="true" />
                      <span>{v.label}</span>
                    </a>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={onRefresh}
              disabled={disabled}
              aria-busy={isRefreshing}
              tooltip="Refresh usage"
              className="max-md:min-h-11"
            >
              <RefreshCw aria-hidden="true" className={isRefreshing ? "motion-safe:animate-spin" : ""} />
              <span>{isRefreshing ? "Refreshing…" : "Refresh usage"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={onTheme}
              tooltip={theme === "dark" ? "Light theme" : "Dark theme"}
              className="max-md:min-h-11"
            >
              {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
              <span>{theme === "dark" ? "Light theme" : "Dark theme"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        {updatedAt && (
          <p className="px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
            Loaded at{" "}
            <time dateTime={updatedAt.toISOString()} className="font-mono text-foreground">
              {clock.format(updatedAt)}
            </time>
          </p>
        )}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function App() {
  const [theme, toggleTheme] = useTheme();
  const view = useView();
  const [info, setInfo] = useState(null);
  const [scope, setScope] = useState(null);
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [justUpdated, setJustUpdated] = useState(false);
  const requestSeq = useRef(0);
  const badgeTimer = useRef(null);

  const load = useCallback(async (which, manual = false) => {
    const seq = ++requestSeq.current;
    if (manual) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      let meta = null;
      if (!which) {
        const r = await fetch("/api/info");
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        meta = await r.json();
        which = meta.scope;
      }
      const response = await fetch(`/api/usage?scope=${which}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (seq !== requestSeq.current) return;
      if (meta) {
        setInfo(meta);
        setScope(which);
      }
      setData(payload);
      setError(false);
      setUpdatedAt(new Date());
      if (manual) {
        setJustUpdated(true);
        if (badgeTimer.current) window.clearTimeout(badgeTimer.current);
        badgeTimer.current = window.setTimeout(
          () => setJustUpdated(false),
          2400,
        );
      }
    } catch {
      if (seq !== requestSeq.current) return;
      setError(true);
    } finally {
      if (seq === requestSeq.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    load(null);
    return () => {
      if (badgeTimer.current) window.clearTimeout(badgeTimer.current);
    };
  }, [load]);

  const refresh = useCallback(() => load(scope, true), [load, scope]);
  const changeScope = useCallback(
    (next) => {
      if (next === scope) return;
      setScope(next);
      setData(null);
      load(next);
    },
    [load, scope],
  );

  const showAll = scope === "all";
  const views = VIEWS.filter((v) => (!v.allOnly || showAll) && (!v.repoOnly || info?.repo));
  const activeView = views.some((v) => v.id === view) ? view : "overview";
  const title = VIEWS.find((v) => v.id === activeView).label;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeView]);
  const where = showAll ? "All projects" : info?.repo?.name;

  const onSetup = useCallback((setup) => setInfo((i) => ({ ...i, setup })), []);

  function renderView() {
    if (activeView === "config") return <ConfigView repo={info?.repo} setup={info?.setup} onSetup={onSetup} />;
    if (activeView === "chat") return <ChatView repo={info?.repo} />;
    if (activeView === "library") return <LibraryView theme={theme} />;
    if (activeView === "docs") return <DocsView />;
    if (activeView === "agents")
      return (
        <>
          <AgentSetupCard setup={info?.setup} />
          <AgentsCard agents={data.agents} totalTokens={data.total.tokens} />
        </>
      );
    if (data.runs.length === 0)
      return (
        <EmptyRunsState
          onRefresh={refresh}
          isRefreshing={isRefreshing}
          scope={scope}
        />
      );
    if (activeView === "activity")
      return <UsageOverTimeCard days={data.days} />;
    if (activeView === "models")
      return <ModelsCard models={data.models} total={data.total} />;
    if (activeView === "runs")
      return <RecentRunsCard runs={data.runs} showProject={showAll} />;
    if (activeView === "projects")
      return <ProjectsCard projects={data.projects} total={data.total} />;
    return (
      <>
        {data.total.calls === 0 && (
          <Alert
            variant="info"
            role="status"
            className="border-info bg-info text-info-foreground"
          >
            <Terminal aria-hidden="true" />
            <AlertTitle>Session started with no finished calls yet</AlertTitle>
            <AlertDescription>
              An agent step may still be in flight. Refresh once a call
              completes.
            </AlertDescription>
          </Alert>
        )}
        <SummaryStrip data={data} />
        <CacheCard total={data.total} benchmark={info?.benchmark} />
        <SavingsChartCard days={data.days} />
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <UsageOverTimeCard
            days={data.days}
            className="min-w-0 xl:col-span-7"
          />
          <AgentsCard
            agents={data.agents}
            totalTokens={data.total.tokens}
            className="min-w-0 xl:col-span-5"
          />
        </div>
      </>
    );
  }

  return (
    <>
      <a
        href="#dashboard-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("dashboard-content")?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:border focus:border-border focus:bg-card focus:px-4 focus:text-sm focus:font-medium focus:text-foreground focus:ring-2 focus:ring-ring"
      >
        Skip to usage data
      </a>

      <SidebarProvider>
        <AppSidebar
          view={activeView}
          views={views}
          info={info}
          scope={scope}
          onScope={changeScope}
          theme={theme}
          onTheme={toggleTheme}
          onRefresh={refresh}
          isRefreshing={isRefreshing}
          disabled={isLoading || isRefreshing || !scope}
          updatedAt={updatedAt}
        />

        <SidebarInset id="dashboard-content" tabIndex={-1} className="min-w-0 px-4 py-6 outline-none sm:px-6 md:py-10 lg:px-10">
          <header className="mb-6 flex items-end justify-between gap-4">
            <SidebarTrigger className="size-11 shrink-0 self-start md:hidden" aria-label="Open the sidebar" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="flex items-center gap-2 truncate text-sm text-muted-foreground">
                {where}
                {justUpdated && (
                  <Badge
                    variant="success"
                    role="status"
                    className="border-success bg-success text-success-foreground"
                  >
                    Updated
                  </Badge>
                )}
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {title}
              </h1>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 shrink-0 md:hidden"
              onClick={refresh}
              disabled={isLoading || isRefreshing || !scope}
              aria-label="Refresh usage"
            >
              <RefreshCw
                aria-hidden="true"
                className={isRefreshing ? "motion-safe:animate-spin" : ""}
              />
            </Button>
          </header>

          <div className="space-y-6">
            {error && data && (
              <Alert
                variant="destructive"
                className="border-destructive bg-destructive text-destructive-foreground"
              >
                <AlertCircle aria-hidden="true" />
                <AlertTitle>Could not refresh usage data</AlertTitle>
                <AlertDescription className="mt-1 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <span>
                    Showing the previous snapshot. Confirm{" "}
                    <code className="font-mono text-xs">orch dashboard</code> is
                    still running in your terminal.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={refresh}
                    disabled={isRefreshing}
                  >
                    Try again
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {error && !data ? (
              <Empty
                role="alert"
                className="border-destructive bg-destructive/40"
              >
                <EmptyHeader>
                  <EmptyMedia
                    variant="icon"
                    className="border-destructive bg-destructive text-destructive-foreground"
                  >
                    <AlertCircle aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle className="text-destructive-foreground">
                    Could not load usage data
                  </EmptyTitle>
                  <EmptyDescription className="text-destructive-foreground/90">
                    The dashboard could not reach its server. Check that{" "}
                    <code className="font-mono text-xs">orch dashboard</code> is
                    still running in your terminal, then try again.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button
                    type="button"
                    className="min-h-11 px-5"
                    onClick={() => load(scope)}
                    disabled={isLoading || isRefreshing}
                  >
                    <RefreshCw aria-hidden="true" />
                    Try again
                  </Button>
                </EmptyContent>
              </Empty>
            ) : !data ? (
              <LoadingSkeleton />
            ) : (
              <>
                {data.skipped > 0 && (
                  <Alert
                    variant="warning"
                    role="status"
                    className="border-warning bg-warning text-warning-foreground"
                  >
                    <AlertTriangle aria-hidden="true" />
                    <AlertTitle>
                      {data.skipped === 1
                        ? "1 unreadable usage file skipped"
                        : `${number.format(data.skipped)} unreadable usage files skipped`}
                    </AlertTitle>
                    <AlertDescription>
                      Invalid or incomplete usage files were left out of these
                      totals.
                    </AlertDescription>
                  </Alert>
                )}
                {renderView()}
              </>
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
