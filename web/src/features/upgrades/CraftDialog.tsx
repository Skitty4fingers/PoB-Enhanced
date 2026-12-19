import { useQuery } from "@tanstack/react-query";
import { Copy, Hammer, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, qs } from "../../api/client";
import { useBuildMutation } from "../../api/hooks";
import type { CraftFamily, CraftMods, ItemCheck } from "../../api/types";
import { ErrorText } from "../../components/ErrorText";
import { ItemVerdict } from "../../components/ItemVerdict";
import { Modal } from "../../components/Modal";

const MAX = { Prefix: 3, Suffix: 3 } as const;

/** "+(5-8) to Strength" at roll 0..1 -> "+7 to Strength" (decimals kept where the range has them). */
function rollLine(line: string, roll: number) {
  return line.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a: string, b: string) => {
    const lo = Number(a), hi = Number(b);
    const v = lo + (hi - lo) * roll;
    return a.includes(".") || b.includes(".") ? v.toFixed(1).replace(/\.0$/, "") : String(Math.round(v));
  });
}

interface Picked {
  family: CraftFamily;
  tier: number; // index into family.tiers
  roll: number;
}

/** "Craft": build an item by hand from the real mod pool of a base and see what it does in the build. */
export function CraftButton({ slot, baseName }: { slot: string; baseName?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} title="Pick a base and its mods yourself, and see what the item does in your build">
        <Hammer size={13} /> Craft
      </button>
      {open && <CraftDialog slot={slot} initialBase={baseName} onClose={() => setOpen(false)} />}
    </>
  );
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function CraftDialog({ slot, initialBase, onClose }: { slot: string; initialBase?: string; onClose: () => void }) {
  const [base, setBase] = useState(initialBase ?? "");
  const [baseQuery, setBaseQuery] = useState("");
  const [itemLevel, setItemLevel] = useState(82);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState(false);

  const bases = useQuery({
    queryKey: ["bases", baseQuery],
    queryFn: () => api.get<{ name: string; type: string }[]>(`/data/bases${qs({ q: baseQuery, limit: 12 })}`),
    enabled: baseQuery.trim().length >= 2,
  });
  const pool = useQuery({
    queryKey: ["craft-mods", base, itemLevel],
    queryFn: () => api.get<CraftMods>(`/craft/mods${qs({ base, itemLevel })}`),
    enabled: !!base,
  });
  useEffect(() => setPicked([]), [base, itemLevel]);

  const text = useMemo(() => {
    const d = pool.data;
    if (!d) return "";
    const implicits = d.base.implicits.map((l) => rollLine(l, 1));
    return [
      "Rarity: RARE", "Crafted Item", d.base.name, `Item Level: ${d.itemLevel}`, `Implicits: ${implicits.length}`, ...implicits,
      ...picked.flatMap((p) => p.family.tiers[p.tier].lines.map((l) => rollLine(l, p.roll))),
    ].join("\n");
  }, [pool.data, picked]);
  const settled = useDebounced(text, 350);
  const check = useQuery({
    queryKey: ["craft-check", slot, settled],
    queryFn: () => api.post<ItemCheck>("/items/check", { text: settled, slot }),
    enabled: !!settled && picked.length > 0,
    placeholderData: (prev) => prev,
  });
  const equip = useBuildMutation(() => api.post("/items/equip", { text, slot }));

  const count = (type: "Prefix" | "Suffix") => picked.filter((p) => p.family.type === type).length;
  const needle = filter.trim().toLowerCase();
  const families = (pool.data?.families ?? []).filter(
    (f) => !picked.some((p) => p.family === f) && (!needle || f.tiers[0].lines.join(" ").toLowerCase().includes(needle)),
  );
  const update = (i: number, change: Partial<Picked>) => setPicked((list) => list.map((p, j) => (j === i ? { ...p, ...change } : p)));

  return (
    <Modal title={`Craft an item for ${slot}`} onClose={onClose} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <div>
            <div className="label mb-1">Base</div>
            {base ? (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-ink-200">{base}</span>
                <button className="text-xs text-gold hover:underline" onClick={() => { setBase(""); setBaseQuery(""); }}>change</button>
                <span className="ml-auto flex items-center gap-1 text-xs text-ink-400">
                  Item level
                  <select className="input w-auto py-0.5" value={itemLevel} onChange={(e) => setItemLevel(Number(e.target.value))}>
                    {[45, 65, 75, 81, 82, 84, 86].map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </span>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search size={14} className="absolute left-2.5 top-2.5 text-ink-400" />
                  <input autoFocus className="input pl-8" placeholder="Search bases (e.g. Expert Plate)" value={baseQuery} onChange={(e) => setBaseQuery(e.target.value)} />
                </div>
                <ul className="mt-1 max-h-48 overflow-y-auto text-sm">
                  {bases.data?.map((b) => (
                    <li key={b.name + b.type}>
                      <button className="w-full rounded px-2 py-1 text-left hover:bg-ink-800" onClick={() => setBase(b.name)}>
                        {b.name} <span className="text-xs text-ink-400">{b.type}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {pool.data && (
            <div>
              <div className="mb-1 flex items-center gap-2">
                <span className="label">Add a mod</span>
                <span className="ml-auto text-xs text-ink-400">{count("Prefix")}/3 prefixes · {count("Suffix")}/3 suffixes</span>
              </div>
              <input className="input mb-1" placeholder="Filter (life, fire, attack speed…)" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <ul className="max-h-72 overflow-y-auto rounded border border-ink-700 text-[13px]">
                {families.map((f) => {
                  const full = count(f.type) >= MAX[f.type];
                  return (
                    <li key={f.type + f.family}>
                      <button disabled={full} onClick={() => setPicked((l) => [...l, { family: f, tier: 0, roll: 0.5 }])}
                        className="flex w-full items-baseline gap-2 px-2 py-1 text-left hover:bg-ink-800 disabled:opacity-40">
                        <span className="w-4 shrink-0 text-[10px] font-semibold text-ink-400" title={f.type}>{f.type[0]}</span>
                        <span className="min-w-0 flex-1 text-magic">{f.tiers[0].lines.join(" / ")}</span>
                        <span className="shrink-0 text-[11px] text-ink-400">{f.tiers.length} tier{f.tiers.length > 1 ? "s" : ""}</span>
                      </button>
                    </li>
                  );
                })}
                {!families.length && <li className="px-2 py-1 text-ink-400">No mod matches.</li>}
              </ul>
            </div>
          )}
          <ErrorText error={pool.error} />
        </div>

        <div className="min-w-0 space-y-3">
          <div className="rounded border border-ink-700 bg-ink-900 p-3 text-sm">
            <div className="font-semibold text-rare">{pool.data?.base.name ?? "Pick a base"}</div>
            {pool.data?.base.implicits.map((l, i) => <div key={i} className="italic text-ink-400">{rollLine(l, 1)}</div>)}
            {picked.length > 0 && <div className="my-1.5 border-t border-ink-700" />}
            <ul className="space-y-2">
              {picked.map((p, i) => {
                const tier = p.family.tiers[p.tier];
                const ranged = tier.lines.some((l) => /\(-?[\d.]+--?[\d.]+\)/.test(l));
                return (
                  <li key={p.family.type + p.family.family}>
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 text-magic">{tier.lines.map((l) => rollLine(l, p.roll)).join(" / ")}</span>
                      <button className="text-ink-400 hover:text-bad" onClick={() => setPicked((l) => l.filter((_, j) => j !== i))} aria-label="Remove mod"><X size={13} /></button>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-400">
                      <select className="input w-auto py-0 text-[11px]" value={p.tier} onChange={(e) => update(i, { tier: Number(e.target.value) })} aria-label="Tier">
                        {p.family.tiers.map((t, k) => <option key={t.id} value={k}>T{t.tier} · ilvl {t.level}</option>)}
                      </select>
                      {ranged && (
                        <label className="flex flex-1 items-center gap-1.5">
                          roll
                          <input type="range" min={0} max={1} step={0.05} value={p.roll} onChange={(e) => update(i, { roll: Number(e.target.value) })} className="flex-1" />
                        </label>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {pool.data && !picked.length && <p className="mt-1 text-xs text-ink-400">Add mods from the list: up to 3 prefixes and 3 suffixes.</p>}
          </div>
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={equip.isPending} onClick={() => equip.mutate(undefined, { onSuccess: onClose })}>
                Equip in {slot}
              </button>
              <button className="btn" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
                <Copy size={13} /> {copied ? "Copied" : "Copy item text"}
              </button>
            </div>
          )}
          <ErrorText error={check.error ?? equip.error} />
          {check.isFetching && !check.data && <p className="text-xs text-ink-400">Measuring in your build…</p>}
          {check.data && picked.length > 0 && (
            <div className={check.isFetching ? "opacity-60 transition-opacity" : ""}><ItemVerdict check={check.data} /></div>
          )}
        </div>
      </div>
    </Modal>
  );
}
