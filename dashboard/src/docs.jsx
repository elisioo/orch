import { useEffect, useState } from "react";
import { currentGuideSection } from "./guide-section.js";
import { Check, Copy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// How to use orch, in the order a new user needs it. Keep it in step with the README and `orch --help`.
const SECTIONS = [
  {
    id: "install",
    title: "1. Install",
    body: (
      <>
        <P>
          orch drives the agent CLIs you already have and are signed in to: Codex (<C>codex</C>),
          Antigravity (<C>agy</C>) and Claude Code (<C>claude</C>). It needs no API keys. Clone it, build the
          dashboard, put it on your PATH, then check which agents it found.
        </P>
        <Cmd>{"git clone https://github.com/elisioo/orch.git\ncd orch\nnpm install --prefix dashboard && npm run build --prefix dashboard\nnpm link"}</Cmd>
        <Cmd>orch doctor</Cmd>
      </>
    ),
  },
  {
    id: "setup",
    title: "2. Set up a project",
    body: (
      <>
        <P>
          Run this once inside the repository you work on. It writes <C>orch.config.json</C> (with your test, lint
          and typecheck scripts as checks) and an <C>AGENTS.md</C> that every agent reads.
        </P>
        <Cmd>orch init</Cmd>
        <P>
          You can change who builds, who verifies, the checks and the models later in <B>Configuration</B>.
        </P>
      </>
    ),
  },
  {
    id: "build",
    title: "3. Build something",
    body: (
      <>
        <P>Describe the change in plain words:</P>
        <Cmd>orch build "add a password reset endpoint with rate limiting"</Cmd>
        <Steps
          items={[
            "orch finds the files your request most likely touches and hands them to the builder with your words.",
            "The builder agent makes the change.",
            "Your checks run. A failure goes straight back to the builder, at no review cost.",
            "A different agent reviews the diff when the checks can't vouch for it: a large change, a sensitive path (auth, payments, migrations), or no test.",
            "Blocking issues go back to the builder until it passes, or after 3 rounds. Nothing is committed.",
          ]}
        />
        <P>
          Useful options: <C>--verify</C> always runs the review, <C>--files a.js,b.js</C> hands over files up front,
          and <C>--tier light|standard|heavy</C> picks the model size.
        </P>
      </>
    ),
  },
  {
    id: "chat",
    title: "4. Or use the Chat here",
    body: (
      <>
        <P>
          <B>Chat</B> runs the same commands from this page. Pick a project (or <B>Choose a folder…</B> for a new
          one), a command and a size, type the task and press Enter. You see each round as it happens, then a short
          reply saying what was done and what to do next, with the full report under it. The tracker above the chat
          counts the tokens used, new and read from the agents' cache.
        </P>
      </>
    ),
  },
  {
    id: "design",
    title: "5. Design the interface",
    body: (
      <>
        <P>
          A designer agent works on the interface and a critic blocks on missing states, accessibility problems,
          broken phone layouts and off-theme styling.
        </P>
        <Cmd>orch design "make the settings page clearer"</Cmd>
        <Cmd>orch build --design "add a billing page that lists invoices"</Cmd>
        <P>
          Pick a look with <C>orch styles</C>, then <C>orch style coss</C> to save one for the project, or{" "}
          <C>--style glass</C> for one run. Put your brand, fonts and colours in <C>DESIGN.md</C>.
        </P>
      </>
    ),
  },
  {
    id: "review",
    title: "6. Review and secure",
    body: (
      <>
        <Cmd>orch review</Cmd>
        <P>
          Reviewers for correctness, security and simplicity check your uncommitted changes in parallel. Add{" "}
          <C>--base main</C> to review everything since <C>main</C>.
        </P>
        <Cmd>orch secure</Cmd>
        <P>
          An auditor looks for exploitable problems, another agent fixes them and the auditor checks each fix.{" "}
          <C>--no-fix</C> only reports. <C>orch guard</C> needs no agent: it keeps secrets and key files out of git.
        </P>
      </>
    ),
  },
  {
    id: "models",
    title: "7. Choose models",
    body: (
      <>
        <P>
          Every call has a size, and the size picks the model: <B>light</B> for small, low-risk edits,{" "}
          <B>standard</B> for most work, <B>heavy</B> for risky code, audits and failed rounds. The builder starts
          small and moves up only when a round fails. Set the models per agent in <B>Configuration</B>, or in{" "}
          <C>orch.config.json</C>:
        </P>
        <Cmd>
          {`"models": {
  "codex": { "light": "gpt-6.2-sol", "standard": "gpt-6.2-sol", "heavy": "gpt-6.3-astra" }
},
"effort": { "codex": { "light": "low", "standard": "high", "heavy": "high" } }`}
        </Cmd>
        <P>
          <B>Agents</B> shows the model each agent gets for each size in this project.
        </P>
      </>
    ),
  },
  {
    id: "tokens",
    title: "8. Read your token use",
    body: (
      <>
        <Cmd>orch dashboard</Cmd>
        <Cmd>orch dashboard --all</Cmd>
        <P>
          Opens this page for the current repository, or for every project with <C>--all</C>. <B>Overview</B> shows
          the tokens used, how many the agents read from their own cache, and orch's measured saving from the benchmark; <B>Runs</B> lists each run, and{" "}
          <B>Usage over time</B>, <B>Agents</B> and <B>Models</B> break it down. Press Refresh in the sidebar after a
          run. After you update orch, stop the dashboard with Ctrl+C and start it again.
        </P>
      </>
    ),
  },
];

function P({ children }) {
  return <p className="text-sm leading-relaxed text-foreground">{children}</p>;
}

function B({ children }) {
  return <span className="font-semibold">{children}</span>;
}

function C({ children }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.8125rem] break-words">{children}</code>;
}

function Steps({ items }) {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-foreground marker:text-muted-foreground">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ol>
  );
}

function Cmd({ children }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(children).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }, () => {});
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg border border-border bg-muted/40 py-2.5 pr-12 pl-3 font-mono text-xs leading-relaxed text-foreground">
        {children}
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy command"}
        title={copied ? "Copied" : "Copy"}
        className="absolute top-1 right-1 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:size-11"
      >
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

export function DocsView() {
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => {
    const cards = SECTIONS.map(({ id }) => document.getElementById(`docs-${id}`));
    const update = () => {
      const height = document.documentElement.clientHeight;
      const scrollHeight = document.documentElement.scrollHeight;
      const atEnd = scrollHeight > height && window.scrollY + height >= scrollHeight - 1;
      setActiveIndex(currentGuideSection(cards.map((card) => card.getBoundingClientRect().top), height, atEnd));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = new ResizeObserver(update);
    cards.forEach((card) => observer.observe(card));
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer.disconnect();
    };
  }, []);
  return (
    <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="On this page" className="lg:sticky lg:top-6 lg:self-start">
        <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">On this page</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 lg:flex-col">
          {SECTIONS.map((s, index) => (
            <li key={s.id}>
              <button
                type="button"
                aria-current={index === activeIndex ? "location" : undefined}
                onClick={() => document.getElementById(`docs-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="rounded-r-md border-l-2 border-transparent px-2 py-1 text-left text-sm text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:underline focus-visible:outline-none aria-[current=location]:border-primary aria-[current=location]:bg-accent aria-[current=location]:font-semibold aria-[current=location]:text-accent-foreground lg:w-full"
              >
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-4">
        {SECTIONS.map((s) => (
          <Card key={s.id} id={`docs-${s.id}`} className="scroll-mt-6">
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">{s.title}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">{s.body}</CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
