import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { StatValue } from "../../api/types";
import { ErrorText } from "../../components/ErrorText";

type Metric = "balanced" | "dps" | "ehp";

const pct = (v: number) => (Math.abs(v) < 0.005 ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(Math.abs(v) < 1 ? 2 : 1)}%`);

/** How much of a stat gives +10%: linear from one typical roll, so a guide rather than an exact figure. */
function forTen(s: StatValue, gain: number) {
  if (gain <= 0.005) return null;
  const rolls = 10 / gain;
  if (rolls > 50) return null;
  if (s.unitMax !== undefined) return `${rolls < 10 ? rolls.toFixed(1) : Math.round(rolls)}× this`;
  const amount = s.unit * rolls;
  // Whole-number stats (skill levels, maximum resistances) can't be had in fractions.
  const shown = s.unit === 1 ? Math.ceil(amount) : amount >= 100 ? Math.round(amount / 10) * 10 : amount >= 10 ? Math.round(amount) : Math.round(amount * 10) / 10;
  const sign = s.label.includes("+#") ? "+" : "";
  return `${sign}${shown}${s.label.includes("#%") ? "%" : ""}`;
}

/** Stat scaling: what a typical roll of each common stat adds now, and how much of it +10% would take. */
export function StatValueSection({ metric }: { metric: Metric }) {
  const q = useQuery({ queryKey: ["power-stats"], queryFn: () => api.get<{ stats: StatValue[] }>("/power/stats"), staleTime: 30_000 });
  const key = (s: StatValue) => (metric === "dps" ? s.dpsPercent : metric === "ehp" ? s.ehpPercent : s.dpsPercent + s.ehpPercent);
  const rows = [...(q.data?.stats ?? [])].sort((a, b) => key(b) - key(a));
  const top = Math.max(0.01, ...rows.map((s) => Math.max(s.dpsPercent, s.ehpPercent)));
  const bar = (v: number, color: string) => (
    <div className="mt-0.5 h-1 w-full rounded bg-ink-800">
      <div className={`h-1 rounded ${color}`} style={{ width: `${Math.max(0, Math.min(100, (v / top) * 100))}%` }} />
    </div>
  );
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-400">
        What one typical roll of each stat adds to this build as it is now, measured by PoB with your Config. Use it to
        weigh mods, runes and passives against each other. Stats that change nothing are left out.
      </p>
      <ErrorText error={q.error} />
      {q.isLoading && <p className="text-sm text-ink-400">Measuring…</p>}
      {rows.length > 0 && (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-700 text-left text-xs text-ink-400">
                <th className="px-4 py-2 font-normal">Stat (typical roll)</th>
                <th className="w-36 px-3 py-2 font-normal">DPS</th>
                <th className="w-36 px-3 py-2 font-normal">EHP</th>
                <th className="px-3 py-2 font-normal" title="Assumes the stat keeps scaling the same way, which it usually does until a cap">For +10% {metric === "ehp" ? "EHP" : "DPS"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const need = forTen(s, metric === "ehp" ? s.ehpPercent : s.dpsPercent);
                return (
                  <tr key={s.text} className="border-b border-ink-800 last:border-0">
                    <td className="px-4 py-1.5 text-magic">{s.text}</td>
                    <td className="px-3 py-1.5">
                      <span className={s.dpsPercent > 0.005 ? "text-good" : s.dpsPercent < -0.005 ? "text-bad" : "text-ink-400"}>{pct(s.dpsPercent)}</span>
                      {bar(s.dpsPercent, "bg-gold")}
                    </td>
                    <td className="px-3 py-1.5">
                      <span className={s.ehpPercent > 0.005 ? "text-good" : s.ehpPercent < -0.005 ? "text-bad" : "text-ink-400"}>{pct(s.ehpPercent)}</span>
                      {bar(s.ehpPercent, "bg-good")}
                    </td>
                    <td className="px-3 py-1.5 text-ink-200">{need ? `≈ ${need}` : <span className="text-ink-400">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
