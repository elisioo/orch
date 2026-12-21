import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sceneOf } from "./workflow-scene.js";
import {
  ArrowLeft,
  Circle,
  CircleCheck,
  CircleX,
  CodeXml,
  FileCode,
  FileSearch,
  Flag,
  Folder,
  ListChecks,
  LoaderCircle,
  Maximize,
  Minus,
  MousePointer2,
  Orbit,
  Package,
  Plus,
  ScanEye,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkle,
  SquareTerminal,
  X,
} from "lucide-react";

// One run as a workflow on a full-page dot grid. The server says what each step is doing and which lines of the
// run belong to it (src/chats.js workflow()). Steps are cards joined left to right; the working step streams its
// latest lines under it, a dot travels along the line into it, and clicking a step opens everything it said.
const W = 236; // card width
const SCENE = 96; // the picture of what the step is doing, on top of the card
const H = SCENE + 84; // card height: picture, header and footer
const STEP = W + 92;
const LANE = H + 48;
const FEED = 92; // room under a card for the lines it is streaming

const KINDS = {
  task: { icon: null },
  files: { icon: FileSearch, tone: "text-sky-600 dark:text-sky-300" },
  write: { icon: CodeXml, tone: "text-violet-600 dark:text-violet-300" },
  checks: { icon: ListChecks, tone: "text-amber-700 dark:text-amber-300" },
  read: { icon: ScanEye, tone: "text-emerald-700 dark:text-emerald-300" },
  guard: { icon: ShieldCheck, tone: "text-rose-600 dark:text-rose-300" },
  deps: { icon: Package, tone: "text-orange-600 dark:text-orange-300" },
  audit: { icon: ShieldAlert, tone: "text-red-600 dark:text-red-300" },
  result: { icon: Flag, tone: "text-slate-600 dark:text-slate-300" },
};
const kindOf = (n) => KINDS[n.id === "audit" ? "audit" : n.kind] || KINDS.write;

const AGENTS = {
  codex: { label: "Codex", icon: SquareTerminal, mark: "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900" },
  claude: { label: "Claude Code", icon: Sparkle, mark: "bg-[#d97757] text-white" },
  agy: { label: "Antigravity", icon: Orbit, mark: "bg-blue-600 text-white" },
};

const PILL = {
  done: { label: "Success", icon: CircleCheck, className: "border-success-foreground/30 bg-success-foreground/10 text-success-foreground" },
  error: { label: "Failed", icon: CircleX, className: "border-destructive-foreground/30 bg-destructive-foreground/10 text-destructive-foreground" },
  skipped: { label: "Skipped", icon: Minus, className: "border-border bg-muted text-foreground" },
  idle: { label: "Idle", icon: Circle, className: "border-border bg-muted text-foreground" },
  active: { label: "Running", icon: LoaderCircle, className: "border-primary/40 bg-primary/10 text-primary" },
};

function layout(nodes) {
  const stages = [];
  for (const n of nodes) {
    if (n.id.startsWith("lens-") && stages.at(-1)?.[0].id.startsWith("lens-")) stages.at(-1).push(n);
    else stages.push([n]);
  }
  const lanes = Math.max(1, ...stages.map((s) => s.length));
  const place = new Map();
  stages.forEach((stage, si) => {
    const offset = ((lanes - stage.length) * LANE) / 2;
    stage.forEach((n, li) => place.set(n.id, { x: si * STEP, y: offset + li * LANE }));
  });
  const edges = [];
  for (let si = 1; si < stages.length; si++) for (const a of stages[si - 1]) for (const b of stages[si]) edges.push([a, b]);
  return { place, edges };
}

const settled = (s) => s === "done" || s === "skipped";
function edgeState(a, b) {
  if (b.state === "active" && settled(a.state)) return "flowing";
  if (settled(a.state) && b.state !== "idle") return "done";
  return "idle";
}

// Right side of one card to the left side of the next, with square turns and rounded corners.
function elbow(from, to) {
  const x1 = from.x + W;
  const y1 = from.y + H / 2;
  const x2 = to.x;
  const y2 = to.y + H / 2;
  if (Math.abs(y2 - y1) < 1) return `M ${x1} ${y1} H ${x2}`;
  const mx = (x1 + x2) / 2;
  const r = Math.min(10, Math.abs(y2 - y1) / 2, Math.abs(mx - x1));
  const dy = y2 > y1 ? 1 : -1;
  return `M ${x1} ${y1} H ${mx - r} Q ${mx} ${y1} ${mx} ${y1 + r * dy} V ${y2 - r * dy} Q ${mx} ${y2} ${mx + r} ${y2} H ${x2}`;
}

// The way back to the builder, over the top of the cards.
function loopBack(from, to, depth) {
  const x1 = from.x + W / 2;
  const x2 = to.x + W / 2;
  const top = Math.min(from.y, to.y) - depth;
  const r = 10;
  return {
    d: `M ${x1} ${from.y} V ${top + r} Q ${x1} ${top} ${x1 - r} ${top} H ${x2 + r} Q ${x2} ${top} ${x2} ${top + r} V ${to.y}`,
    label: { x: (x1 + x2) / 2, y: top },
  };
}

const STROKE = { idle: "var(--border)", done: "color-mix(in oklab, var(--muted-foreground) 55%, transparent)", flowing: "var(--primary)", loop: "var(--warning-foreground)" };

function duration(ms) {
  if (ms === null || ms === undefined || ms < 0) return null;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

function timeOf(node, workflow) {
  if (!workflow.timed || node.kind === "task" || node.kind === "result") return null;
  const ms = node.spent + (node.since !== null ? workflow.elapsed - node.since : 0);
  return ms >= 50 ? duration(ms) : null;
}

function AgentMark({ agent, size = "size-5" }) {
  const a = AGENTS[agent];
  if (!a) return <span className={`flex ${size} items-center justify-center rounded-full bg-muted`} aria-hidden="true"><img src="/logo.png" alt="" className="size-full rounded-full" draggable={false} /></span>;
  const Icon = a.icon;
  return (
    <span className={`flex ${size} shrink-0 items-center justify-center rounded-full ${a.mark}`} title={a.label}>
      <Icon className="size-3" aria-hidden="true" />
    </span>
  );
}

function StepIcon({ node, className = "size-9" }) {
  const kind = kindOf(node);
  const Icon = kind.icon;
  return (
    <span className={`flex ${className} shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60 ${kind.tone || ""}`}>
      {Icon ? <Icon className="size-[18px]" aria-hidden="true" /> : <img src="/logo.png" alt="" className="size-6 rounded-md" draggable={false} />}
    </span>
  );
}

function Pill({ state }) {
  const p = PILL[state] || PILL.idle;
  const Icon = p.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${p.className}`}>
      <Icon className={`size-3 ${state === "active" ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
      {p.label}
    </span>
  );
}

// The working step's latest lines, scrolling in under its card as orch prints them.
function Feed({ lines }) {
  const shown = lines.slice(-3);
  const start = lines.length - shown.length;
  return (
    <div className="pointer-events-none absolute top-full left-3 right-3 rounded-b-lg border border-t-0 border-primary/30 bg-card/90 px-3 py-2 font-mono text-[11px] leading-5 backdrop-blur" aria-hidden="true">
      {shown.length === 0 && <p className="text-muted-foreground">starting…</p>}
      {shown.map((line, i) => (
        <p key={start + i} className={`truncate ${i === shown.length - 1 ? "feed-in text-foreground" : "text-muted-foreground"}`}>
          {line}
          {i === shown.length - 1 && <span className="caret" />}
        </p>
      ))}
    </div>
  );
}

// A small picture of what the step is doing, like a live thumbnail on a design canvas. It moves while the step works.
const CODE = [
  [0, 46, "bg-violet-500/70"],
  [1, 62, "bg-sky-500/60"],
  [2, 38, "bg-muted-foreground/40"],
  [2, 54, "bg-emerald-500/60"],
  [1, 30, "bg-muted-foreground/40"],
];

function CodeLines({ live, faded }) {
  return (
    <div className={`space-y-1.5 px-2.5 pt-2 ${faded ? "opacity-40" : ""}`}>
      {CODE.map(([indent, width, tone], i) => (
        <div key={i} className="flex h-1.5 items-center" style={{ paddingLeft: indent * 10 }}>
          <span
            className={`block h-full rounded-full ${tone} ${live && i === CODE.length - 1 ? "scene-type" : ""}`}
            style={{ width: `${width}%` }}
          />
          {live && i === CODE.length - 1 && <span className="caret !h-2 !w-1" />}
        </div>
      ))}
    </div>
  );
}

function Artboard({ live, faded }) {
  const block = (delay) => (live ? { className: "scene-pop", style: { animationDelay: `${delay}s` } } : { className: "", style: {} });
  const b = [block(0), block(0.3), block(0.6), block(0.9), block(1.2)];
  return (
    <div className={`absolute inset-2 flex flex-col gap-1 rounded-md bg-background p-1.5 shadow-sm ${faded ? "opacity-40" : ""}`}>
      <div className={`h-1.5 w-1/3 rounded-full bg-muted-foreground/40 ${b[0].className}`} style={b[0].style} />
      <div className={`flex-1 rounded bg-gradient-to-br from-violet-500/30 to-sky-500/30 ${b[1].className}`} style={b[1].style} />
      <div className="flex h-4 gap-1">
        {[2, 3, 4].map((i) => (
          <div key={i} className={`flex-1 rounded bg-muted ${b[i].className}`} style={b[i].style} />
        ))}
      </div>
    </div>
  );
}

function Caption({ children, tone = "text-muted-foreground" }) {
  if (!children) return null;
  return <span className={`absolute right-1.5 bottom-1.5 rounded border border-border bg-card/90 px-1 text-[10px] font-medium ${tone}`}>{children}</span>;
}

function Scene({ node, command, live }) {
  const scene = sceneOf(node, command);
  let body;
  if (scene.type === "code") {
    body = (
      <>
        <div className="flex h-4 items-center gap-1 border-b border-border bg-card/60 px-2">
          {["bg-rose-400/70", "bg-amber-400/70", "bg-emerald-400/70"].map((c) => (
            <i key={c} className={`size-1.5 rounded-full ${c}`} />
          ))}
        </div>
        <CodeLines live={live} />
        <Caption>{scene.caption}</Caption>
      </>
    );
  } else if (scene.type === "canvas") {
    body = (
      <>
        <Artboard live={live} />
        {live && <MousePointer2 className="scene-cursor absolute top-6 left-10 size-3.5 fill-primary text-primary" aria-hidden="true" />}
        <Caption>{scene.caption}</Caption>
      </>
    );
  } else if (scene.type === "files") {
    const rows = scene.files;
    body = (
      <div className="space-y-1 p-2 text-[10px] leading-4 text-foreground">
        <p className="flex items-center gap-1 font-medium text-muted-foreground">
          <Folder className="size-3 text-sky-600 dark:text-sky-300" aria-hidden="true" />
          {scene.count ? `${scene.count} file${scene.count === 1 ? "" : "s"}` : "project"}
        </p>
        {rows.map((f, i) => (
          <p key={i} className={`flex items-center gap-1 pl-3 ${live ? "feed-in" : ""}`} style={{ animationDelay: `${i * 0.1}s` }}>
            <FileCode className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate font-mono">{f}</span>
          </p>
        ))}
        {rows.length === 0 && [70, 50].map((w) => <span key={w} className="ml-3 block h-1.5 rounded-full bg-muted-foreground/25" style={{ width: `${w}%` }} />)}
        {scene.more > 0 && <p className="pl-3 text-muted-foreground">+{scene.more} more</p>}
      </div>
    );
  } else if (scene.type === "checks") {
    const rows = scene.items.length ? scene.items : [null, null, null];
    body = (
      <div className="space-y-1.5 p-2 text-[10px] leading-4">
        {rows.map((c, i) => (
          <p key={i} className="flex items-center gap-1.5">
            {c ? (
              c.ok ? <CircleCheck className="size-3 shrink-0 text-success-foreground" aria-hidden="true" /> : <CircleX className="size-3 shrink-0 text-destructive-foreground" aria-hidden="true" />
            ) : live && i === 0 ? (
              <LoaderCircle className="size-3 shrink-0 text-primary motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <Circle className="size-3 shrink-0 text-muted-foreground/50" aria-hidden="true" />
            )}
            {c ? <span className="truncate font-mono text-foreground">{c.name}</span> : <span className="block h-1.5 rounded-full bg-muted-foreground/25" style={{ width: `${60 - i * 12}%` }} />}
          </p>
        ))}
        <Caption>{scene.more > 0 && `+${scene.more} more`}</Caption>
      </div>
    );
  } else if (scene.type === "review") {
    body = (
      <>
        {scene.over === "canvas" ? <Artboard faded /> : <CodeLines faded />}
        {live && <span className="scene-scan absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-transparent via-primary/25 to-transparent" aria-hidden="true" />}
        {scene.issues > 0 &&
          [0, 1].slice(0, scene.issues).map((i) => (
            <span key={i} className="absolute right-3 size-2 rounded-full bg-destructive-foreground ring-2 ring-destructive-foreground/25" style={{ top: 16 + i * 22 }} aria-hidden="true" />
          ))}
        <span className={`absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card shadow-sm ${live ? "scene-float" : ""}`}>
          <Search className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
        </span>
        <Caption tone={scene.issues ? "text-destructive-foreground" : "text-muted-foreground"}>{scene.caption}</Caption>
      </>
    );
  } else if (scene.type === "shield" || scene.type === "packages") {
    const Icon = scene.type === "shield" ? ShieldCheck : Package;
    const tone = scene.type === "shield" ? "text-rose-600 dark:text-rose-300" : "text-orange-600 dark:text-orange-300";
    body = (
      <div className="flex h-full items-center justify-center gap-2">
        {(scene.type === "shield" ? [1] : [0, 1, 2]).map((i) => (
          <span key={i} className={`flex size-9 items-center justify-center rounded-lg border border-border bg-card shadow-sm ${live ? "scene-float" : ""}`} style={{ animationDelay: `${i * 0.2}s` }}>
            <Icon className={`size-4 ${tone}`} aria-hidden="true" />
          </span>
        ))}
      </div>
    );
  } else if (scene.type === "prompt") {
    body = (
      <div className="flex h-full items-center px-3">
        <p className="w-full rounded-lg rounded-bl-sm border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-foreground shadow-sm">
          <span className="text-muted-foreground">$ </span>
          {scene.text}
        </p>
      </div>
    );
  } else {
    const p = PILL[node.state] || PILL.idle;
    const Icon = node.state === "idle" ? Flag : p.icon;
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-1">
        <Icon className={`size-7 ${node.state === "done" ? "text-success-foreground" : node.state === "error" ? "text-destructive-foreground" : "text-muted-foreground/60"}`} aria-hidden="true" />
        <span className="text-[10px] text-muted-foreground">{node.state === "idle" ? "waiting" : node.detail}</span>
      </div>
    );
  }
  return (
    <div className="p-1.5 pb-0" style={{ height: SCENE }} aria-hidden="true">
      <div className={`relative h-full overflow-hidden rounded-lg border bg-muted/40 ${live ? "border-primary/40" : "border-border"}`}>{body}</div>
    </div>
  );
}

function Card({ node, at, workflow, command, live, selected }) {
  const time = timeOf(node, workflow);
  const ring = {
    active: "border-primary node-glow",
    error: "border-destructive-foreground/60",
    idle: "border-border",
    done: "border-border",
    skipped: "border-dashed border-border",
  }[node.state];
  return (
    <li
      data-node={node.id}
      tabIndex={0}
      aria-label={`${node.title}: ${PILL[node.state]?.label}. ${node.detail}. Press Enter to read what it did.`}
      className="absolute cursor-pointer outline-none select-none focus-visible:[&>div]:ring-2 focus-visible:[&>div]:ring-ring"
      style={{ left: at.x, top: at.y, width: W }}
    >
      <div className={`relative rounded-xl border bg-card shadow-sm transition-[border-color,opacity] ${ring} ${selected ? "ring-2 ring-primary" : ""} ${node.state === "idle" || node.state === "skipped" ? "opacity-70" : ""}`}>
        <span className="absolute top-1/2 -left-[5px] size-2 -translate-y-1/2 rounded-full border border-background bg-muted-foreground" aria-hidden="true" />
        <span className="absolute top-1/2 -right-[5px] size-2 -translate-y-1/2 rounded-full border border-background bg-muted-foreground" aria-hidden="true" />
        <Scene node={node} command={command} live={live} />
        <div className="flex h-12 items-center gap-2.5 px-3">
          <StepIcon node={node} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{node.title}</p>
            <p className={`truncate text-xs ${node.state === "active" ? "shimmer font-medium" : node.state === "error" ? "text-destructive-foreground" : "text-muted-foreground"}`} title={node.detail}>
              {node.detail || " "}
            </p>
          </div>
        </div>
        <div className="flex h-9 items-center gap-2 border-t border-border px-3 text-xs text-muted-foreground">
          <AgentMark agent={node.agent} />
          <span className="tabular-nums">{time || (node.state === "idle" ? "Not run" : node.state === "skipped" ? "Not needed" : node.state === "active" ? "Working" : "Done")}</span>
          <span className="ml-auto">
            <Pill state={node.state} />
          </span>
        </div>
      </div>
      {live && <Feed lines={node.lines || []} />}
    </li>
  );
}

// Everything one step said, live while it works.
function StepLog({ node, workflow, running, onClose }) {
  const end = useRef(null);
  const count = node.lines?.length || 0;
  useEffect(() => {
    if (running) end.current?.scrollIntoView({ block: "end" });
  }, [count, running]);
  const time = timeOf(node, workflow);
  return (
    <aside aria-label={`What ${node.title} did`} className="absolute top-0 right-0 bottom-0 flex w-full max-w-[400px] flex-col border-l border-border bg-background/95 backdrop-blur">
      <header className="flex items-start gap-3 border-b border-border p-4">
        <StepIcon node={node} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">{node.title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{node.detail}</p>
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Pill state={node.state} />
            {node.agent && (
              <span className="flex items-center gap-1.5">
                <AgentMark agent={node.agent} size="size-4" />
                {AGENTS[node.agent]?.label}
              </span>
            )}
            {time && <span className="tabular-nums">{time}</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:size-8"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 font-mono text-xs leading-6">
        {count === 0 ? (
          <p className="font-sans text-muted-foreground">{node.state === "idle" ? "This step has not run yet." : "orch printed nothing for this step."}</p>
        ) : (
          <ol aria-live={running && node.state === "active" ? "polite" : undefined}>
            {node.lines.map((line, i) => (
              <li key={i} className={`border-l-2 pl-3 break-words ${/^FAIL\b|error|blocking/i.test(line) ? "border-destructive-foreground text-destructive-foreground" : /^pass\b/.test(line) ? "border-success-foreground text-foreground" : "border-border text-foreground"}`}>
                {line}
              </li>
            ))}
          </ol>
        )}
        <div ref={end} />
      </div>
    </aside>
  );
}

function useSize(ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function WorkflowView({ turn, index, count, onBack }) {
  const canvas = useRef(null);
  const size = useSize(canvas);
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [moved, setMoved] = useState({}); // steps the user dragged: id -> { dx, dy }
  const [open, setOpen] = useState(null); // the step whose lines are shown on the right
  const touched = useRef(false);
  const drag = useRef(null);

  const workflow = turn?.workflow;
  const nodes = workflow?.nodes || [];
  const { place: base, edges } = layout(nodes);
  const place = new Map([...base].map(([id, p]) => [id, { x: p.x + (moved[id]?.dx || 0), y: p.y + (moved[id]?.dy || 0) }]));
  const running = turn?.status === "running";
  const write = nodes.find((n) => n.id === "write");
  const backs = write ? ["checks", "read"].map((id) => nodes.find((n) => n.id === id)).filter((n) => n && (n.state === "error" || workflow.backFrom?.includes(n.id))) : [];
  const opened = nodes.find((n) => n.id === open);

  const fit = useCallback(() => {
    if (!size.w || !nodes.length) return;
    const pts = [...place.values()];
    const minX = Math.min(...pts.map((p) => p.x)) - 40;
    const maxX = Math.max(...pts.map((p) => p.x)) + W + 40;
    const minY = Math.min(...pts.map((p) => p.y)) - (backs.length ? 80 : 30);
    const maxY = Math.max(...pts.map((p) => p.y)) + H + FEED;
    const room = size.w - (open ? 400 : 0);
    const z = clamp(Math.min((room - 48) / (maxX - minX), (size.h - 150) / (maxY - minY)), 0.35, 1.2);
    setView({ z, x: (room - (maxX - minX) * z) / 2 - minX * z, y: 70 + (size.h - 70 - (maxY - minY) * z) / 2 - minY * z });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h, nodes.length, backs.length, Boolean(open), JSON.stringify(moved)]);

  // Fit when it opens, when the window changes size and when steps appear, until the user moves the view.
  useEffect(() => {
    if (!touched.current) fit();
  }, [fit]);
  useEffect(() => {
    touched.current = false;
    setMoved({});
    setOpen(null);
  }, [turn?.tag]);

  // Escape closes the step's lines first; the chat page handles the next Escape (back to chat).
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const zoomAt = useCallback((factor, cx, cy) => {
    touched.current = true;
    setView((v) => {
      const z = clamp(v.z * factor, 0.3, 2.5);
      return { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z };
    });
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // Dragging a card moves it, dragging the grid moves everything, and a click without a drag opens the card.
  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    const id = e.target.closest("[data-node]")?.dataset.node;
    drag.current = { id, x: e.clientX, y: e.clientY, travel: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    d.travel += Math.abs(dx) + Math.abs(dy);
    if (d.travel < 4) return;
    touched.current = true;
    if (d.id) setMoved((m) => ({ ...m, [d.id]: { dx: (m[d.id]?.dx || 0) + dx / view.z, dy: (m[d.id]?.dy || 0) + dy / view.z } }));
    else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.id && d.travel < 4) setOpen((o) => (o === d.id ? null : d.id));
  };
  const refit = () => {
    touched.current = false;
    setMoved({});
    fit();
  };
  const onKeyDown = (e) => {
    const id = e.target.closest?.("[data-node]")?.dataset.node;
    if (id && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setOpen(id);
      return;
    }
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    if (step) {
      e.preventDefault();
      touched.current = true;
      setView((v) => ({ ...v, x: v.x + step[0], y: v.y + step[1] }));
    } else if (e.key === "+" || e.key === "=") zoomAt(1.2, size.w / 2, size.h / 2);
    else if (e.key === "-") zoomAt(1 / 1.2, size.w / 2, size.h / 2);
    else if (e.key === "0") refit();
  };

  const grid = 20 * view.z;
  const controls = [
    ["Zoom out", Minus, () => zoomAt(1 / 1.2, size.w / 2, size.h / 2)],
    ["Zoom in", Plus, () => zoomAt(1.2, size.w / 2, size.h / 2)],
    ["Fit to screen", Maximize, refit],
  ];

  return (
    <div className="fixed inset-0 z-50 bg-background">
      <div
        ref={canvas}
        tabIndex={0}
        role="region"
        aria-label="Workflow diagram. Drag to move it or a step, scroll to zoom, click a step to read what it did."
        className="dot-grid absolute inset-0 cursor-grab touch-none overflow-hidden outline-none active:cursor-grabbing"
        style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKeyDown}
      >
        {workflow ? (
          <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
            <svg className="absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true">
              {edges.map(([a, b]) => {
                const s = edgeState(a, b);
                const d = elbow(place.get(a.id), place.get(b.id));
                return (
                  <g key={`${a.id}-${b.id}`}>
                    <path d={d} fill="none" stroke={STROKE[s]} strokeWidth={s === "flowing" ? 2 : 1.5} strokeDasharray={s === "done" ? undefined : "5 5"} className={s === "flowing" && running ? "edge-flow" : undefined} />
                    {s === "flowing" && running && (
                      <circle r="4.5" fill="var(--primary)" className="motion-reduce:hidden" style={{ filter: "drop-shadow(0 0 6px var(--primary))" }}>
                        <animateMotion dur="1.4s" repeatCount="indefinite" path={d} />
                      </circle>
                    )}
                  </g>
                );
              })}
              {backs.map((n, i) => {
                const { d } = loopBack(place.get(n.id), place.get("write"), 44 + i * 26);
                const live = n.state === "error" && running;
                return (
                  <g key={`back-${n.id}`} opacity={n.state === "error" ? 1 : 0.6}>
                    <path d={d} fill="none" stroke={STROKE.loop} strokeWidth={1.5} strokeDasharray="4 5" className={live ? "edge-flow" : undefined} />
                    {live && (
                      <circle r="4" fill="var(--warning-foreground)" className="motion-reduce:hidden">
                        <animateMotion dur="1.8s" repeatCount="indefinite" path={d} />
                      </circle>
                    )}
                  </g>
                );
              })}
            </svg>
            {backs.map((n, i) => {
              const { label } = loopBack(place.get(n.id), place.get("write"), 44 + i * 26);
              return (
                <span
                  key={`label-${n.id}`}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-foreground"
                  style={{ left: label.x, top: label.y }}
                >
                  {n.id === "checks" ? "Checks failed: fix" : "Blocking: fix"}
                </span>
              );
            })}
            <ol>
              {nodes.map((n) => (
                <Card key={n.id} node={n} at={place.get(n.id)} workflow={workflow} command={turn.command} live={running && n.state === "active"} selected={open === n.id} />
              ))}
            </ol>
          </div>
        ) : (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Start a run, and its steps show here as a live workflow.</p>
        )}
      </div>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-background/80 px-4 text-sm font-medium text-foreground backdrop-blur hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:min-h-9"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to chat
        </button>
        {workflow && (
          <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-full bg-background/80 px-3 py-1.5 text-sm backdrop-blur">
            <span className={`size-2 shrink-0 rounded-full ${running ? "bg-primary motion-safe:animate-pulse" : turn.status === "passed" ? "bg-success-foreground" : "bg-muted-foreground"}`} aria-hidden="true" />
            <span className="truncate text-foreground" aria-live="polite">
              {running ? (workflow.now ? <><span className="text-muted-foreground">Now · </span>{workflow.now}</> : "Starting…") : `Finished: ${turn.status}`}
            </span>
            <span className="hidden shrink-0 text-xs text-muted-foreground tabular-nums sm:inline">
              · orch {turn.command}
              {workflow.round > 0 && ` · round ${workflow.round}`}
              {workflow.timed && workflow.elapsed !== null && ` · ${duration(workflow.elapsed)}`}
              {count > 1 && ` · run ${index + 1} of ${count}`}
            </span>
          </div>
        )}
      </header>

      {opened && <StepLog node={opened} workflow={workflow} running={running} onClose={() => setOpen(null)} />}

      <div className="absolute bottom-4 left-4 flex items-center gap-1 rounded-full border border-border bg-background/80 p-1 backdrop-blur">
        {controls.map(([label, Icon, onClick]) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:size-8"
          >
            <Icon className="size-4" aria-hidden="true" />
          </button>
        ))}
        <span className="px-2 text-xs text-muted-foreground tabular-nums">{Math.round(view.z * 100)}%</span>
      </div>
      {!opened && <p className="pointer-events-none absolute right-4 bottom-5 hidden text-xs text-muted-foreground sm:block">Click a step to read it · drag to move · scroll to zoom · Esc to go back</p>}
    </div>
  );
}
