import { Flame } from "lucide-react";
import { useMemo, useState } from "react";
import type { Advice, LayoutNode, NodePower } from "../../api/types";
import { heatColor } from "./renderer";

type Metric = Advice["metric"];
const fmt = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(v !== 0 && Math.abs(v) < 1 ? 2 : 1)}%`;

/** A passive's value under the chosen metric: alone, and (untaken notables) for the whole path to it. */
export function score(n: Pick<NodePower, "dps" | "ehp">, metric: Metric) {
  return metric === "dps" ? n.dps : metric === "ehp" ? n.ehp : n.dps + n.ehp;
}

function pathScore(n: NodePower, metric: Metric) {
  return n.pathDps !== undefined ? score({ dps: n.pathDps, ehp: n.pathEhp ?? 0 }, metric) : score(n, metric);
}

export type PowerView = "take" | "taken";

/** Heat (0..1) for the passives in view (to take, or taken), and the taken notables that add nothing. Values below a
 *  tenth of the best are left uncoloured so the tree shows where value is, not every small passive. */
export function heatMap(nodes: NodePower[], metric: Metric, view: PowerView, byId: Map<number, LayoutNode>) {
  const heat = new Map<number, number>();
  const dead = new Set<number>();
  const group = nodes.filter((n) => !!n.taken === (view === "taken"));
  const max = Math.max(0.01, ...group.map((n) => score(n, metric)));
  for (const n of group) {
    const t = score(n, metric) / max;
    if (t >= 0.1) heat.set(n.id, t ** 0.75);
  }
  for (const n of nodes) {
    // A taken notable or keystone that adds nothing (small passives are often just the way through).
    const type = byId.get(n.id)?.type;
    if (n.taken && !n.unread && n.dps < 0.01 && n.ehp < 0.01 && (type === "Notable" || type === "Keystone")) dead.add(n.id);
  }
  return { heat, dead };
}

/** The heatmap's ranking: the best passives to take, or what each taken one is worth. */
export function PowerPanel({ nodes, loading, metric, onMetric, view, onView, byId, onShow }: {
  nodes?: NodePower[];
  loading: boolean;
  metric: Metric;
  onMetric: (m: Metric) => void;
  view: PowerView;
  onView: (v: PowerView) => void;
  byId: Map<number, LayoutNode>;
  onShow: (id: number) => void;
}) {
  const [perPoint, setPerPoint] = useState(true);
  const rows = useMemo(() => {
    const list = (nodes ?? []).filter((n) => (view === "taken" ? n.taken : !n.taken));
    const key = (n: NodePower) =>
      view === "taken" ? score(n, metric) : perPoint ? pathScore(n, metric) / n.points : score(n, metric);
    const sorted = [...list].sort((a, b) => (view === "taken" ? key(a) - key(b) : key(b) - key(a)));
    // Small travel passives crowd the list of things to take: show notables, keystones and anything that helps.
    return sorted.filter((n) => view === "taken" || byId.get(n.id)?.type !== "Normal" || score(n, metric) >= 0.5).slice(0, 60);
  }, [nodes, view, perPoint, metric, byId]);
  const top = rows.length ? Math.max(0.01, ...rows.map((n) => Math.abs(score(n, metric)))) : 1;

  return (
    <aside className="hidden w-72 shrink-0 flex-col border-l border-ink-700 bg-ink-900 text-sm lg:flex">
      <div className="space-y-2 border-b border-ink-700 px-3 py-2">
        <div className="flex items-center gap-2">
          <Flame size={14} className="text-[#fb923c]" />
          <span className="font-semibold text-gold-soft">Passive value</span>
          <select className="input ml-auto w-auto py-0.5 text-xs" value={metric} onChange={(e) => onMetric(e.target.value as Metric)} aria-label="Value by">
            <option value="balanced">Balanced</option>
            <option value="dps">Damage</option>
            <option value="ehp">Defence</option>
          </select>
        </div>
        <div className="flex gap-1 text-xs">
          {(["take", "taken"] as const).map((v) => (
            <button key={v} onClick={() => onView(v)} aria-pressed={view === v}
              className={`rounded px-2 py-0.5 ${view === v ? "bg-ink-800 text-gold-soft" : "text-ink-400 hover:text-ink-200"}`}>
              {v === "take" ? "Best to take" : "Taken, weakest first"}
            </button>
          ))}
        </div>
        {view === "take" && (
          <label className="flex items-center gap-1.5 text-xs text-ink-400" title="Rank by the value of the whole path divided by its points">
            <input type="checkbox" checked={perPoint} onChange={(e) => setPerPoint(e.target.checked)} /> Rank by value per point
          </label>
        )}
        <div className="flex items-center gap-1.5 text-[11px] text-ink-400">
          less
          <span className="h-1.5 flex-1 rounded" style={{ background: `linear-gradient(90deg, ${heatColor(0.1, 0.5)}, ${heatColor(0.5)}, ${heatColor(1)})` }} />
          more
        </div>
      </div>
      {loading && !nodes && <p className="px-3 py-2 text-xs text-ink-400">Measuring every passive within reach…</p>}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {rows.map((n) => {
          const node = byId.get(n.id);
          const v = score(n, metric);
          const path = n.pathDps !== undefined ? pathScore(n, metric) : undefined;
          return (
            <li key={n.id}>
              <button className="block w-full px-3 py-1.5 text-left hover:bg-ink-800" onClick={() => onShow(n.id)}>
                <div className="flex items-baseline gap-2">
                  <span className={`min-w-0 flex-1 truncate ${n.taken ? "text-gold-soft" : "text-ink-200"}`}>{node?.name ?? `Node ${n.id}`}</span>
                  <span className={`text-xs ${v >= 0.01 ? "text-good" : "text-ink-400"}`}>{fmt(v)}</span>
                </div>
                <div className="mt-0.5 h-1 rounded bg-ink-800">
                  <div className="h-1 rounded" style={{ width: `${Math.min(100, (Math.abs(v) / top) * 100)}%`, background: heatColor(Math.sqrt(Math.abs(v) / top)) }} />
                </div>
                <div className="mt-0.5 text-[11px] text-ink-400">
                  {n.taken
                    ? (v < 0.01 ? (n.unread ? "has stats PoB can't measure" : "adds nothing measurable") : "lost if refunded")
                    : <>{n.points} pt{n.points === 1 ? "" : "s"}{path !== undefined && <> · path {fmt(path)} ({fmt(path / n.points)}/pt)</>}</>}
                  {n.unread && !n.taken ? " · partly unmeasured" : ""}
                </div>
              </button>
            </li>
          );
        })}
        {nodes && !rows.length && <li className="px-3 py-2 text-xs text-ink-400">Nothing measurable here.</li>}
      </ul>
      <p className="border-t border-ink-700 px-3 py-2 text-[11px] text-ink-400">
        Each passive measured on its own by PoB with your Config. Click one to find it on the tree.
      </p>
    </aside>
  );
}
