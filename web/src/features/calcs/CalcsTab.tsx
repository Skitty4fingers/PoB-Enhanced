import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { api, qs } from "../../api/client";
import type { CalcsBreakdownSection, CalcsData, CalcsSection } from "../../api/types";
import { ColorText, stripColors } from "../../components/ColorText";
import { ErrorText } from "../../components/ErrorText";

type Mode = CalcsData["mode"];
const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "EFFECTIVE", label: "Effective", hint: "Buffs, combat conditions and the enemy's resistances and curses" },
  { id: "COMBAT", label: "In combat", hint: "Buffs and combat conditions, before the enemy's defences" },
  { id: "BUFFED", label: "Buffed", hint: "With your buffs, out of combat" },
  { id: "UNBUFFED", label: "Unbuffed", hint: "Character sheet values: no buffs" },
];

// Section groups as PoB lays them out: offence, then defence and the rest.
const GROUPS: Record<number, string> = { 1: "Offence", 2: "Defence", 3: "Other" };

interface Selected {
  ref: string;
  title: string;
  value: string;
}

/** PoB's Calcs tab: every number behind the build, grouped as in PoB, with the breakdown of any value one click away. */
export function CalcsTab() {
  const [mode, setMode] = useState<Mode>("EFFECTIVE");
  const [minion, setMinion] = useState(false);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Selected | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const calcs = useQuery({
    queryKey: ["calcs", mode, minion],
    queryFn: () => api.get<CalcsData>(`/calcs${qs({ mode, minion: minion || undefined })}`),
    placeholderData: (prev) => prev,
  });
  const needle = filter.trim().toLowerCase();
  const sections = useMemo(() => {
    const list = calcs.data?.sections ?? [];
    if (!needle) return list;
    return list
      .map((s): CalcsSection => ({
        ...s,
        subsections: s.subsections
          .map((u) => ({
            ...u,
            rows: stripColors(u.label).toLowerCase().includes(needle)
              ? u.rows
              : u.rows.filter((r) => stripColors(r.label).toLowerCase().includes(needle)),
          }))
          .filter((u) => u.rows.length),
      }))
      .filter((s) => s.subsections.length);
  }, [calcs.data, needle]);
  const groups = [1, 2, 3].map((g) => ({ g, list: sections.filter((s) => (GROUPS[s.group] ? s.group : 3) === g) })).filter((x) => x.list.length);
  const toggle = (key: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search size={14} className="absolute left-2.5 top-2.5 text-ink-400" />
            <input className="input pl-8" placeholder="Find a stat (crit, leech, block…)" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <div className="flex gap-1 rounded border border-ink-700 p-0.5" role="group" aria-label="Calculation mode">
            {MODES.map((m) => (
              <button key={m.id} title={m.hint} onClick={() => setMode(m.id)} aria-pressed={mode === m.id}
                className={`rounded px-2.5 py-1 text-sm ${mode === m.id ? "bg-ink-800 text-gold-soft" : "text-ink-400 hover:text-ink-200"}`}>
                {m.label}
              </button>
            ))}
          </div>
          {calcs.data?.hasMinion && (
            <label className="flex items-center gap-1.5 text-xs text-ink-400">
              <input type="checkbox" checked={minion} onChange={(e) => setMinion(e.target.checked)} /> Minion
            </label>
          )}
          <span className="ml-auto text-xs text-ink-400">
            {calcs.data?.skill ? <>Main skill: <span className="text-ink-200">{stripColors(calcs.data.skill)}</span> · </> : null}
            click a value to see how it's made
          </span>
        </div>
        <ErrorText error={calcs.error} />
        {calcs.isLoading && <p className="text-sm text-ink-400">Calculating…</p>}
        {groups.map(({ g, list }) => (
          <section key={g}>
            <h2 className="label mb-2">{GROUPS[g]}</h2>
            <div className="columns-1 gap-4 xl:columns-2 2xl:columns-3">
              {list.map((s) => (
                <SectionCard key={s.id} section={s} collapsed={collapsed} onToggle={toggle} selected={selected?.ref}
                  onSelect={setSelected} />
              ))}
            </div>
          </section>
        ))}
        {calcs.data && !sections.length && <p className="text-sm text-ink-400">No stat matches “{filter}”.</p>}
      </div>
      {selected && <BreakdownPanel selected={selected} mode={mode} minion={minion} onClose={() => setSelected(null)} />}
    </div>
  );
}

function SectionCard({ section, collapsed, onToggle, selected, onSelect }: {
  section: CalcsSection;
  collapsed: Set<string>;
  onToggle: (key: string) => void;
  selected?: string;
  onSelect: (s: Selected) => void;
}) {
  return (
    <div className="panel mb-4 break-inside-avoid overflow-hidden" style={{ borderLeft: `3px solid ${section.color ?? "#4a515c"}` }}>
      {section.subsections.map((u, i) => {
        const key = `${section.id}:${i}`;
        const shut = collapsed.has(key);
        const header = u.rows[0]?.label === undefined ? u.rows[0] : undefined; // a column-heading row (Physical, Fire...)
        const body = header ? u.rows.slice(1) : u.rows;
        return (
          <div key={key} className={i ? "border-t border-ink-700" : ""}>
            <button className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left" onClick={() => onToggle(key)} aria-expanded={!shut}>
              {shut ? <ChevronRight size={13} className="text-ink-400" /> : <ChevronDown size={13} className="text-ink-400" />}
              <span className="text-sm font-semibold text-ink-200"><ColorText text={u.label} /></span>
              {u.extra && <span className="ml-auto truncate text-xs text-ink-400"><ColorText text={u.extra} /></span>}
            </button>
            {!shut && (
              <table className="mb-1.5 w-full text-[13px]">
                {header && (
                  <thead>
                    <tr className="text-xs text-ink-400">
                      <th />
                      {header.cells.map((c, j) => <th key={j} className="px-2 text-right font-normal"><ColorText text={c.text} /></th>)}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {body.map((r, j) => (
                    <tr key={j} className="hover:bg-ink-800/60">
                      <td className="whitespace-nowrap py-0.5 pl-3 pr-2 text-ink-400" style={r.color ? { color: r.color } : undefined}>{r.label}</td>
                      {r.cells.map((c, k) => (
                        <td key={k} className="px-2 py-0.5 text-right tabular-nums">
                          {c.breakdown && c.ref ? (
                            <button onClick={() => onSelect({ ref: c.ref!, title: `${stripColors(u.label)}: ${r.label ?? ""}`, value: c.text })}
                              className={`rounded px-1 hover:bg-gold/15 hover:text-gold-soft ${selected === c.ref ? "bg-gold/20 text-gold-soft" : "text-ink-200"}`}>
                              <ColorText text={c.text} />
                            </button>
                          ) : <span className="px-1 text-ink-200"><ColorText text={c.text} /></span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BreakdownPanel({ selected, mode, minion, onClose }: { selected: Selected; mode: Mode; minion: boolean; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["calcs-breakdown", selected.ref, mode, minion],
    queryFn: () => api.get<{ sections: CalcsBreakdownSection[] }>(`/calcs/breakdown${qs({ ref: selected.ref, mode, minion: minion || undefined })}`),
  });
  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-[min(30rem,100vw)] flex-col border-l border-ink-700 bg-ink-900 shadow-2xl 2xl:static 2xl:z-auto 2xl:shadow-none">
      <div className="flex items-start gap-2 border-b border-ink-700 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs text-ink-400">{selected.title}</div>
          <div className="text-lg font-semibold text-gold-soft"><ColorText text={selected.value} /></div>
        </div>
        <button className="btn btn-ghost" onClick={onClose} aria-label="Close breakdown"><X size={16} /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
        <ErrorText error={q.error} />
        {q.isLoading && <p className="text-ink-400">Loading…</p>}
        {q.data && !q.data.sections.length && <p className="text-ink-400">PoB has no breakdown for this value.</p>}
        {q.data?.sections.map((s, i) =>
          s.type === "text" ? (
            <div key={i} className="space-y-0.5 rounded bg-ink-850 px-3 py-2 font-mono text-xs text-ink-200">
              {s.lines.map((l, j) => <div key={j}><ColorText text={l} /></div>)}
            </div>
          ) : (
            <div key={i}>
              {s.label && <div className="label mb-1"><ColorText text={s.label} /></div>}
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="text-left text-xs text-ink-400">
                      {s.cols.map((c) => <th key={c.key} className={`px-1.5 py-1 font-normal ${c.right ? "text-right" : ""}`}>{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r, j) => (
                      <tr key={j} className="border-t border-ink-800">
                        {s.cols.map((c) => (
                          <td key={c.key} className={`px-1.5 py-1 align-top ${c.right ? "text-right tabular-nums text-ink-200" : "text-ink-400"}`}>
                            <ColorText text={r[c.key]} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {s.footer && <div className="mt-1 text-xs text-ink-400"><ColorText text={s.footer} /></div>}
            </div>
          ),
        )}
      </div>
    </aside>
  );
}
