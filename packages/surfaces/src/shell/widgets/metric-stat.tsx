import type { LibertyStore } from "@liberty/client";
import type { MetricSeries } from "@liberty/domain";
import { StatBars } from "@liberty/ds";
import { useEffect, useState } from "react";
import type { BlockOf } from "./hydration";
import { useOptionalLiberty } from "./hydration";
import { buildMetricStatModel } from "./stat-model";

function useMetricSeries(
  store: LibertyStore | null,
  metric: BlockOf<"metric_chart">["params"]["metric"],
  days: number,
): MetricSeries | null {
  const [series, setSeries] = useState<MetricSeries | null>(null);
  useEffect(() => {
    if (!store || typeof store.metric !== "function") return;
    let live = true;
    void store
      .metric(metric, days)
      .then((next) => {
        if (live) setSeries(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [store, metric, days]);
  return series;
}

/** Measured metric stat card backed by `store.metric()` and DS `StatBars`. */
export function MetricStatWidget({ block }: { readonly block: BlockOf<"metric_chart"> }) {
  const store = useOptionalLiberty();
  const series = useMetricSeries(store, block.params.metric, block.params.days);
  const model = buildMetricStatModel(block.params.metric, series);

  return (
    <div className="arrive min-w-0">
      <StatBars
        label={model.label}
        value={model.value}
        {...(model.detail ? { detail: model.detail } : {})}
        detailTone={model.detailTone}
        bars={model.bars}
        summary={model.summary}
      />
    </div>
  );
}
