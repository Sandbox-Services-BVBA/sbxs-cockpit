"use client";

import { useState } from "react";
import useSWR from "swr";
import { WidgetTile } from "../widget-tile";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from "recharts";
import { cn } from "@/lib/utils";
import type { WeightReading } from "@/lib/health-weight";

const PERIODS = [
  { key: "2m", label: "2M" }, { key: "6m", label: "6M" },
  { key: "1y", label: "1Y" }, { key: "2y", label: "2Y" }, { key: "5y", label: "5Y" },
] as const;
type Period = (typeof PERIODS)[number]["key"];
type Metric = "weight_kg" | "body_fat_percent";
interface HealthData {
  weights: WeightReading[];
  latestWeight?: WeightReading;
  latestBodyFat?: Pick<WeightReading, "body_fat_percent" | "recorded_at" | "source">;
  totalCount: number;
}

const fetcher = async (url: string): Promise<HealthData> => {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load weight readings");
  return response.json();
};
const formatDate = (date: string) => new Date(date).toLocaleDateString("en-GB", {
  day: "numeric", month: "short", year: "2-digit",
});

function CustomTooltip({ active, payload, unit }: {
  active?: boolean;
  payload?: Array<{ payload: { value: number | null; recorded_at: string } }>;
  unit: string;
}) {
  const point = payload?.[0]?.payload;
  if (!active || point?.value == null) return null;
  return (
    <div className="bg-popover border border-border rounded-md px-2 py-1 text-xs shadow-lg">
      <span className="font-semibold">{point.value.toFixed(1)} {unit}</span>
      <span className="text-muted-foreground ml-1.5">{formatDate(point.recorded_at)}</span>
    </div>
  );
}

export function WeightWidget() {
  const [period, setPeriod] = useState<Period>("2m");
  const [metric, setMetric] = useState<Metric>("weight_kg");
  const { data, error } = useSWR(`/api/health?period=${period}`, fetcher, {
    refreshInterval: 300000, dedupingInterval: 30000, keepPreviousData: true,
  });
  const isFat = metric === "body_fat_percent";
  const unit = isFat ? "%" : "kg";
  const latest = isFat ? data?.latestBodyFat : data?.latestWeight;
  const latestValue = isFat ? data?.latestBodyFat?.body_fat_percent : data?.latestWeight?.weight_kg;
  const chartData = (data?.weights ?? []).map((reading) => ({
    value: reading[metric], recorded_at: reading.recorded_at,
    ts: new Date(reading.recorded_at).getTime(),
  }));
  const values = chartData.flatMap((point) => point.value == null ? [] : [point.value]);
  const change = values.length > 1 ? values[values.length - 1] - values[0] : null;

  return (
    <WidgetTile title="Weight & body fat" size="md" bodyClassName="flex min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
          <div className="flex rounded-md bg-muted/50 p-0.5" role="group" aria-label="Measurement">
            {([ ["weight_kg", "Weight"], ["body_fat_percent", "Body fat"] ] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}
                className={cn("px-2 py-1 rounded text-tiny font-medium", metric === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-0.5 rounded-md bg-muted/50 p-0.5" role="group" aria-label="Chart period">
            {PERIODS.map((p) => (
              <button key={p.key} type="button" aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}
                className={cn("px-1.5 py-1 rounded text-tiny font-medium", period === p.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="shrink-0">
          {latestValue != null && latest ? (
            <>
              <div className="flex flex-wrap items-baseline gap-1.5">
                <span className="text-3xl font-bold tracking-tight">{latestValue.toFixed(1)}</span>
                <span className="text-xs text-muted-foreground">{unit}{isFat ? " estimated" : ""}</span>
                {change !== null && (
                  <span className="ml-1 text-tiny text-muted-foreground" title="Last minus first reading in the selected period">
                    {change > 0 ? "+" : ""}{change.toFixed(1)} {isFat ? "pp" : "kg"} in period
                  </span>
                )}
              </div>
              <p className="text-tiny text-muted-foreground">Latest {isFat ? "estimate" : "reading"} · {formatDate(latest.recorded_at)}</p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              {!data && !error ? "Loading…" : isFat ? "No body-fat estimates synced yet." : "No weight readings yet."}
            </p>
          )}
          {!isFat && data?.latestBodyFat?.body_fat_percent != null && (
            <p className="mt-1 text-tiny text-muted-foreground">
              Body fat estimate {data.latestBodyFat.body_fat_percent.toFixed(1)}% · {formatDate(data.latestBodyFat.recorded_at)}
            </p>
          )}
          {error && <p className="text-xs text-destructive" role="status">Readings could not refresh. {data ? "Showing previous data." : "Try again shortly."}</p>}
          {data?.totalCount === 0 && <a href="/api/fitbit/auth" className="text-xs text-primary hover:underline">Connect Fitbit</a>}
        </div>

        {values.length > 1 ? (
          <div className="-mx-1 min-h-20 min-w-0 flex-1" role="img" aria-label={`${isFat ? "Estimated body fat" : "Weight"} trend, ${values.length} readings, ${unit}`}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <XAxis dataKey="ts" type="number" domain={["dataMin", "dataMax"]} hide />
                <YAxis domain={[Math.max(0, Math.floor(Math.min(...values) - 1)), Math.ceil(Math.max(...values) + 1)]}
                  tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickFormatter={(value: number) => value.toFixed(1)}
                  tickLine={false} axisLine={false} width={35} />
                <Tooltip content={<CustomTooltip unit={unit} />} />
                <Line type="linear" dataKey="value" connectNulls={false} stroke="var(--sbxs-coral)" strokeWidth={1.5}
                  dot={isFat ? { r: 2 } : false} activeDot={{ r: 3, fill: "var(--sbxs-coral)" }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="flex min-h-20 flex-1 items-center justify-center text-xs text-muted-foreground">
            {values.length === 1 ? "Only 1 reading in this period" : "No readings in this period"}
          </p>
        )}

        <div className="shrink-0 text-tiny text-muted-foreground">
          {isFat && <p className="mb-1">Scale estimate, not a muscle measurement. Compare trends, not tiny changes.</p>}
          <div className="flex justify-between gap-2">
            <span>{values.length} {isFat ? "estimates" : "readings"} in period</span>
            {!isFat && data && data.totalCount > values.length && <span>{data.totalCount} total stored</span>}
          </div>
        </div>
      </div>
    </WidgetTile>
  );
}
