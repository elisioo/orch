import { useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("en");

// Two lines per day: all tokens, and the new ones. The gap is what the agents read from their own prompt cache,
// which they do with or without orch, so it is not shown as orch's saving.
const config = {
  without: { label: "All tokens", color: "var(--warning-foreground)" },
  processed: { label: "New tokens", color: "var(--success-foreground)" },
};

const day = (value, opts) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });

export function SavingsChartCard({ days }) {
  const [shown, setShown] = useState({ without: true, processed: true });
  const rows = days.map((d) => {
    const saved = Math.min(d.cached, d.input);
    return { date: d.name, without: d.tokens, processed: d.tokens - saved, saved };
  });
  const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
  const totals = { without: sum("without"), processed: sum("processed"), saved: sum("saved") };
  const less = totals.without ? Math.round((totals.saved / totals.without) * 100) : 0;
  // Keep one line on: hiding both would leave an empty chart.
  const toggle = (key) => setShown((s) => (s[key] && Object.values(s).filter(Boolean).length === 1 ? s : { ...s, [key]: !s[key] }));

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="block border-b border-border p-0 sm:p-0">
        <div className="flex flex-col gap-1 px-5 py-4 sm:px-6">
          <CardTitle>Tokens over time</CardTitle>
          <CardDescription>
            All tokens and new tokens per day (UTC). The gap between the lines is what the agents read from their own cache.
          </CardDescription>
        </div>
        <div className="grid grid-cols-1 border-t border-border sm:grid-cols-3">
          {Object.entries(config).map(([key, c]) => (
            <button
              key={key}
              type="button"
              aria-pressed={shown[key]}
              onClick={() => toggle(key)}
              className="flex min-h-11 flex-col justify-center gap-1 border-border px-5 py-3 text-left transition-colors not-first:border-t hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset aria-pressed:bg-muted/50 sm:px-6 sm:py-4 sm:not-first:border-t-0 sm:not-first:border-l"
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  className="size-2.5 shrink-0 rounded-full border-2"
                  style={{ borderColor: c.color, background: shown[key] ? c.color : "transparent" }}
                  aria-hidden="true"
                />
                {c.label}
              </span>
              <span className="text-lg leading-none font-semibold text-foreground tabular-nums sm:text-2xl">
                {compact.format(totals[key])}
              </span>
            </button>
          ))}
          <div className="flex flex-col justify-center gap-1 border-t border-border px-5 py-3 sm:border-t-0 sm:border-l sm:px-6 sm:py-4">
            <span className="text-xs text-muted-foreground">Read from cache</span>
            <span className="text-lg leading-none font-semibold text-foreground tabular-nums sm:text-2xl">
              {compact.format(totals.saved)}
              <span className="ml-1.5 text-xs font-medium text-muted-foreground">{less}% of all</span>
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-2 py-4 sm:p-6">
        <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
          <LineChart accessibilityLayer data={rows} margin={{ left: 4, right: 12, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={32}
              tickFormatter={(v) => day(v, { month: "short", day: "numeric" })}
            />
            <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => compact.format(v)} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  className="w-[13rem]"
                  labelFormatter={(v) => day(v, { month: "short", day: "numeric", year: "numeric" })}
                  formatter={(value, name, item) => (
                    <div className="flex w-full items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: item.color }} aria-hidden="true" />
                      <span className="text-muted-foreground">{config[name]?.label}</span>
                      <span className="ml-auto font-mono font-medium text-foreground tabular-nums">{number.format(value)}</span>
                    </div>
                  )}
                />
              }
            />
            {Object.keys(config).map(
              (key) =>
                shown[key] && (
                  <Line
                    key={key}
                    dataKey={key}
                    type="monotone"
                    stroke={`var(--color-${key})`}
                    strokeWidth={2}
                    strokeDasharray={key === "without" ? "5 4" : undefined}
                    dot={rows.length < 3}
                    isAnimationActive={false}
                  />
                ),
            )}
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
