import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Copy,
  FolderGit2,
  FolderOpen,
  LoaderCircle,
  MessageSquarePlus,
  Database,
  RefreshCcw,
  Square,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Message, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Workflow as WorkflowIcon } from "lucide-react";
import { WorkflowView } from "./workflow.jsx";
import { chatOptions, hasUnfilledSuggestion, suggestionDraft, suggestions } from "./chat-suggestions.js";

const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const COMMANDS = [
  { id: "build", label: "Build", hint: "Write code, run checks, get it verified", prompt: true },
  { id: "design", label: "Design", hint: "Design an interface, then critique it", prompt: true },
  { id: "review", label: "Review", hint: "Review the uncommitted changes", prompt: false },
  { id: "secure", label: "Secure", hint: "Check for secrets and sensitive files", prompt: false },
];
const SIZES = [
  { id: "", label: "Auto size" },
  { id: "light", label: "Light" },
  { id: "standard", label: "Standard" },
  { id: "heavy", label: "Heavy" },
];
const STATUS = {
  running: { label: "Running", className: "border-info bg-info text-info-foreground" },
  passed: { label: "Passed", className: "border-success bg-success text-success-foreground" },
  "not passed": { label: "Not passed", className: "border-warning bg-warning text-warning-foreground" },
  stopped: { label: "Stopped", className: "border-border bg-muted text-muted-foreground" },
  error: { label: "Failed", className: "border-destructive bg-destructive text-destructive-foreground" },
};

async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `The server answered ${r.status}.`);
  return data;
}

function Action({ label, children, ...props }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-9 md:size-8" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function StepIcon({ status }) {
  if (status === "running") return <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />;
  if (status === "error") return <CircleAlert aria-hidden="true" />;
  return <CircleCheck aria-hidden="true" />;
}

function ProgressGroup({ group }) {
  const [open, setOpen] = useState();
  const lineStatus = group.status === "done" ? undefined : group.status;
  if (!group.steps.length)
    return (
      <TraceLine status={lineStatus}>
        <TraceIcon>
          <StepIcon status={group.status} />
        </TraceIcon>
        <TraceTitle>{group.title}</TraceTitle>
      </TraceLine>
    );
  return (
    <TraceCollapsible open={open ?? group.status !== "done"} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={lineStatus}>
          <TraceIcon>
            <StepIcon status={group.status} />
          </TraceIcon>
          <TraceTitle>{group.title}</TraceTitle>
          <TraceDescription>
            {group.steps.length} step{group.steps.length === 1 ? "" : "s"}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <Trace>
          {group.steps.map((step, i) => (
            <TraceLine key={i} status={step.status === "done" ? undefined : step.status}>
              <TraceIcon>
                <StepIcon status={step.status} />
              </TraceIcon>
              <TraceTitle className={step.check ? "font-mono text-xs" : undefined}>{step.title}</TraceTitle>
            </TraceLine>
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function TurnUsage({ usage }) {
  if (!usage?.calls) return null;
  return (
    <span className="tabular-nums">
      {compact.format(usage.tokens)} tokens · {compact.format(usage.fresh)} new · {compact.format(usage.saved)} from cache
    </span>
  );
}

function Turn({ turn, onRetry, onWorkflow, busy }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const status = STATUS[turn.status] || STATUS.error;
  const running = turn.status === "running";
  return (
    <>
      <Message align="end">
        <MessageContent className="gap-2">
          <Bubble align="end" variant="muted">
            <BubbleContent>
              <span className="mb-1 block font-mono text-xs text-muted-foreground">
                orch {turn.command}
                {Object.entries(turn.options || {}).map(([k, v]) => ` --${k} ${Array.isArray(v) ? v.join(",") : v}`)}
              </span>
              {turn.prompt && <span className="whitespace-pre-wrap">{turn.prompt}</span>}
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent className="gap-3">
          {turn.progress?.length > 0 ? (
            <Trace aria-live="polite">
              {turn.progress.map((g, i) => (
                <ProgressGroup key={i} group={g} />
              ))}
            </Trace>
          ) : (
            running && (
              <Trace>
                <TraceLine status="running">
                  <TraceIcon>
                    <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
                  </TraceIcon>
                  <TraceTitle>Starting orch</TraceTitle>
                </TraceLine>
              </Trace>
            )
          )}
          {turn.outcome && (
            <div className="space-y-2 text-sm leading-relaxed text-foreground">
              <p className="whitespace-pre-wrap">{turn.outcome.done}</p>
              <p>
                <span className="font-semibold">Next: </span>
                {turn.outcome.next}
              </p>
            </div>
          )}
          {turn.report && (
            <Trace>
              <TraceCollapsible defaultOpen={!turn.outcome}>
                <TraceCollapsibleTrigger>
                  <TraceLine>
                    <TraceTitle>Full report</TraceTitle>
                  </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                  <pre className="mt-2 max-h-[32rem] overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground">
                    {turn.report}
                  </pre>
                </TraceCollapsibleContent>
              </TraceCollapsible>
            </Trace>
          )}
          <MessageFooter className="flex-wrap gap-x-3 gap-y-1 px-0">
            <Badge variant="outline" className={status.className}>
              {status.label}
            </Badge>
            <TurnUsage usage={turn.usage} />
            <Button type="button" size="sm" variant="outline" className="min-h-11 rounded-full md:min-h-8" onClick={() => onWorkflow(turn)}>
              <WorkflowIcon aria-hidden="true" />
              View workflow
            </Button>
            {!running && (
              <span className="ml-auto flex items-center">
                {turn.report && (
                  <Action
                    label={copied ? "Copied" : "Copy report"}
                    onClick={() => navigator.clipboard.writeText(turn.report).then(() => setCopied(true), () => {})}
                  >
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  </Action>
                )}
                <Action label="Run again" onClick={() => onRetry(turn)} disabled={busy}>
                  <RefreshCcw aria-hidden="true" />
                </Action>
              </span>
            )}
          </MessageFooter>
        </MessageContent>
      </Message>
    </>
  );
}

// Cache reads are input the agents read back from their own prompt cache: they happen with or without orch and are
// still charged at a reduced rate, so they are shown as what they are, not as orch's saving.
function Tracker({ usage, running }) {
  const u = usage || { tokens: 0, fresh: 0, saved: 0, calls: 0 };
  const less = u.tokens ? Math.round((u.saved / u.tokens) * 100) : 0;
  const stats = [
    { label: "All tokens", value: compact.format(u.tokens), detail: "everything the agents handled" },
    { label: "New tokens", value: compact.format(u.fresh), detail: "not read from cache" },
    { label: "Read from cache", value: compact.format(u.saved), detail: u.tokens ? `${less}% of all, charged at a reduced rate` : "the agents' own prompt cache", highlight: true },
    { label: "Agent calls", value: number.format(u.calls), detail: running ? "updating while it runs" : "in this chat" },
  ];
  return (
    <section aria-label="Tokens used in this chat" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="rounded-xl border border-border bg-card p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {s.highlight && <Database className="size-3.5" aria-hidden="true" />}
            {s.label}
            {running && s.highlight && <span className="ml-auto size-2 rounded-full bg-primary motion-safe:animate-pulse" aria-label="updating live" />}
          </p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{s.value}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{s.detail}</p>
        </div>
      ))}
    </section>
  );
}

function Picker({ label, value, options, onChange, disabled, empty, extra }) {
  const current = options.find((o) => o.id === value) || options[0] || { label: empty };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<InputGroupButton size="xs" variant="ghost" className="min-h-9 md:min-h-0" disabled={disabled} aria-label={`${label}: ${current.label}`} />}>
        <span className="text-foreground">{current.label}</span>
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.id} value={o.id} closeOnClick className="pr-8">
              <span className="flex flex-col">
                <span>{o.label}</span>
                {o.hint && <span className="text-xs break-all text-muted-foreground">{o.hint}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {extra && (
          <>
            {options.length > 0 && <DropdownMenuSeparator />}
            {extra}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Composer({ onSend, onStop, running, disabled, lockedProject, onNewChat, projects, project, onProject, onPickFolder, picking, showScrollDown, onScrollDown }) {
  const [text, setText] = useState("");
  const [command, setCommand] = useState("build");
  const [tier, setTier] = useState("");
  const spec = COMMANDS.find((c) => c.id === command);
  const incomplete = spec.prompt && hasUnfilledSuggestion(text);
  const ready = !disabled && !running && project && (!spec.prompt || (text.trim() && !incomplete));
  const send = async () => {
    if (!ready) return;
    const ok = await onSend({ command, prompt: spec.prompt ? text : "", options: chatOptions(command, text, tier) });
    if (ok) setText("");
  };
  return (
    <form
      className="sticky bottom-0 -mx-1 bg-background/95 px-1 pt-2 pb-4 backdrop-blur"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {showScrollDown && (
        <Button
          type="button"
          size="icon"
          variant="outline"
          aria-label="Scroll to latest messages"
          onClick={onScrollDown}
          className="absolute -top-11 left-1/2 size-9 -translate-x-1/2 rounded-full bg-card/95 shadow-md backdrop-blur hover:bg-accent"
        >
          <ArrowDown className="size-4" aria-hidden="true" />
        </Button>
      )}
      {suggestions[command] && !text && !running && (
        <div role="group" aria-label="Prompt suggestions" className="mb-2 flex gap-2 overflow-x-auto xl:mx-auto xl:max-w-3xl">
          {suggestions[command].map(([label, instruction]) => (
            <Button key={label} type="button" size="sm" variant="outline" disabled={disabled}
              className="min-h-8 shrink-0 rounded-full py-1"
              onClick={(event) => {
                const input = event.currentTarget.form.elements.namedItem("prompt");
                const draft = suggestionDraft(instruction);
                setText(draft);
                requestAnimationFrame(() => {
                  input.focus({ preventScroll: true });
                  input.setSelectionRange(draft.indexOf("["), draft.indexOf("]") + 1);
                });
              }}>
              {label}
            </Button>
          ))}
        </div>
      )}
      {incomplete && <p className="mb-2 text-xs text-muted-foreground xl:mx-auto xl:max-w-3xl">Replace the bracketed details before sending.</p>}
      <InputGroup className="bg-card xl:mx-auto xl:max-w-3xl">
        <InputGroupTextarea
          name="prompt"
          aria-label={spec.prompt ? `Task for orch ${command}` : `orch ${command} needs no task`}
          placeholder={spec.prompt ? `What should orch ${command}? Press Enter to start, Shift+Enter for a new line.` : `orch ${command} works on the project as it is. Press Send to start.`}
          value={spec.prompt ? text : ""}
          disabled={!spec.prompt || disabled}
          rows={3}
          className="field-sizing-fixed h-20 overflow-y-auto"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <InputGroupAddon align="block-end" className="flex-wrap gap-1">
          {lockedProject ? (
            // A chat stays in one project, so follow-ups and Run again land in the same place. Say so, and offer the way out.
            <>
              <span className="flex min-h-9 items-center gap-1.5 px-1.5 text-xs md:min-h-0" title="This chat's runs all happen in this project">
                <FolderGit2 className="size-3.5" aria-hidden="true" />
                {lockedProject}
              </span>
              <InputGroupButton type="button" size="xs" variant="ghost" className="min-h-9 text-muted-foreground md:min-h-0" onClick={onNewChat} disabled={running}>
                <FolderOpen aria-hidden="true" />
                Use another project
              </InputGroupButton>
            </>
          ) : (
            <Picker label="Project" value={project || ""} options={projects.map((p) => ({ id: p.path, label: p.name, hint: p.path }))} onChange={onProject}
              disabled={running || picking}
              empty={picking ? "Choosing…" : "No projects"}
              extra={
                <DropdownMenuItem onClick={onPickFolder}>
                  <FolderOpen aria-hidden="true" />
                  Choose a folder…
                </DropdownMenuItem>
              }
            />
          )}
          <Picker label="Command" value={command} options={COMMANDS} onChange={setCommand} disabled={running} />
          <Picker label="Size" value={tier} options={SIZES} onChange={setTier} disabled={running} />
          {running ? (
            <InputGroupButton type="button" size="icon-sm" variant="outline" className="ml-auto size-9 rounded-full md:size-8" onClick={onStop} aria-label="Stop the run">
              <Square className="fill-current" aria-hidden="true" />
            </InputGroupButton>
          ) : (
            <InputGroupButton type="submit" size="icon-sm" variant="default" className="ml-auto size-9 rounded-full md:size-8" disabled={!ready} aria-label="Start the run">
              <ArrowUp aria-hidden="true" />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

export function ChatView({ repo }) {
  const [list, setList] = useState(null);
  const [chat, setChat] = useState(null);
  const [selected, setSelected] = useState(null);
  const [project, setProject] = useState(repo?.path || null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  // The run whose workflow fills the page (its tag), or null for the conversation. Back or Escape returns.
  const [viewing, setViewing] = useState(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  useEffect(() => {
    if (!viewing) return;
    const onKey = (e) => e.key === "Escape" && setViewing(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewing]);

  const hasTurns = Boolean(chat?.turns?.length);
  const lastTurn = chat?.turns?.at(-1);
  const updateScrollDown = useCallback(() => {
    if (!hasTurns || viewing) {
      setShowScrollDown(false);
      return;
    }
    const distance = document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
    setShowScrollDown(distance > 160);
  }, [hasTurns, viewing]);

  useEffect(() => {
    updateScrollDown();
    const frame = requestAnimationFrame(updateScrollDown);
    window.addEventListener("scroll", updateScrollDown, { passive: true });
    window.addEventListener("resize", updateScrollDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updateScrollDown);
      window.removeEventListener("resize", updateScrollDown);
    };
  }, [updateScrollDown, chat?.id, chat?.turns?.length, lastTurn?.status, lastTurn?.progress?.length, lastTurn?.report?.length]);

  const scrollToBottom = useCallback(() => {
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
  }, []);

  const loadList = useCallback(async () => {
    try {
      const r = await fetch("/api/chats");
      if (r.status === 404) throw new Error("This orch dashboard was started before Chat existed. Stop it with Ctrl+C in its terminal and run orch dashboard again.");
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `The server answered ${r.status}.`);
      setList(data);
      setProject((p) => p || data.projects[0]?.path || null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  const loadChat = useCallback(async (id) => {
    try {
      const data = await api(`/api/chats/${id}`);
      setChat((c) => (c && c.id !== id ? c : data));
      return data;
    } catch (e) {
      setError(e.message);
      return null;
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (!selected) {
      setChat(null);
      return;
    }
    let stop = false;
    let timer;
    const tick = async () => {
      const data = await loadChat(selected);
      if (stop) return;
      if (data?.running) timer = setTimeout(tick, 1500);
      else loadList();
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [selected, loadChat, loadList, chat?.running]);

  async function send({ command, prompt, options }) {
    setSending(true);
    setError(null);
    try {
      const saved = await api("/api/chats", { chatId: chat?.id, project: chat?.project || project, command, prompt, options });
      setChat({ ...saved, running: true, turns: saved.turns });
      setSelected(saved.id);
      loadList();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setSending(false);
    }
  }

  const [picking, setPicking] = useState(false);
  async function pickFolder() {
    setPicking(true);
    setError(null);
    try {
      const data = await api("/api/projects/pick", {});
      if (data.project) {
        setList((l) => ({ ...(l || { chats: [] }), projects: data.projects }));
        setProject(data.project.path);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setPicking(false);
    }
  }

  async function stop() {
    try {
      await api(`/api/chats/${chat.id}/stop`, {});
    } catch (e) {
      setError(e.message);
    }
  }

  const projects = list?.projects || [];
  const running = Boolean(chat?.running);

  const shown = viewing ? chat?.turns.findIndex((t) => t.tag === viewing) ?? -1 : -1;
  if (shown >= 0) {
    return <WorkflowView turn={chat.turns[shown]} index={shown} count={chat.turns.length} onBack={() => setViewing(null)} />;
  }

  return (
    <div className="grid min-h-[calc(100dvh-12rem)] grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <Card className="h-fit lg:sticky lg:top-6">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-sm">Chats</CardTitle>
          <Button type="button" size="sm" variant="outline" className="min-h-9 md:min-h-8" onClick={() => setSelected(null)}>
            <MessageSquarePlus aria-hidden="true" />
            New
          </Button>
        </CardHeader>
        <CardContent className="max-h-[50dvh] overflow-y-auto px-2 pb-3 lg:max-h-[70dvh]">
          {!list ? (
            <p className="px-2 text-sm text-muted-foreground">Loading…</p>
          ) : list.chats.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">Chats you start here are saved in ~/.orch/chats.</p>
          ) : (
            <ul className="space-y-1">
              {list.chats.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(c.id)}
                    aria-current={c.id === selected ? "true" : undefined}
                    className="flex min-h-11 w-full flex-col items-start rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-muted"
                  >
                    <span className="flex w-full items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">{c.title}</span>
                      {c.running && <LoaderCircle className="ml-auto size-3.5 shrink-0 motion-safe:animate-spin" aria-label="running" />}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {c.project.split(/[\\/]/).pop()} · {c.turns} run{c.turns === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="flex min-w-0 flex-col gap-5">
        <Tracker usage={chat?.usage} running={running} />

        {error && (
          <Alert variant="destructive" role="alert" className="border-destructive bg-destructive text-destructive-foreground">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Could not do that</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="flex min-h-64 flex-1 flex-col gap-6">
          {chat ? (
            chat.turns.map((t) => <Turn key={t.tag} turn={t} busy={running || sending} onRetry={(turn) => send(turn)} onWorkflow={(turn) => setViewing(turn.tag)} />)
          ) : (
            <div className="m-auto max-w-md text-center text-sm text-muted-foreground">
              <p className="text-base font-medium text-foreground">Start an orch run from here</p>
              <p className="mt-1">
                Pick a project and a command, describe the task, and press Enter. It runs the same as <code className="font-mono">orch build "…"</code> in a terminal, and
                the token counts above update while it works.
              </p>
              {list && projects.length === 0 && <p className="mt-3">No projects yet: run orch once in a repository, or start the dashboard inside one.</p>}
            </div>
          )}
        </div>

        <Composer
          onSend={send}
          onStop={stop}
          running={running}
          disabled={sending || !list}
          lockedProject={chat ? chat.projectName || chat.project : null}
          onNewChat={() => setSelected(null)}
          projects={projects}
          project={project}
          onProject={setProject}
          onPickFolder={pickFolder}
          picking={picking}
          showScrollDown={showScrollDown}
          onScrollDown={scrollToBottom}
        />
      </div>
    </div>
  );
}
