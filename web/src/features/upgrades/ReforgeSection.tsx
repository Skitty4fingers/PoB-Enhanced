import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, FlaskConical, Hammer } from "lucide-react";
import { useState } from "react";
import { api, qs } from "../../api/client";
import { useBuildMutation, useSlots } from "../../api/hooks";
import type { ReforgeAdvice, ReforgeMod, ReforgeOutcome, ReforgePick } from "../../api/types";
import { ErrorText } from "../../components/ErrorText";
import { ItemArt } from "../../components/ItemArt";

type Metric = "balanced" | "dps" | "ehp";
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
const tone = (v: number) => (v > 0.05 ? "text-good" : v < -0.05 ? "text-bad" : "text-ink-400");
const share = (v: number) => (v > 0 && v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);

export function ReforgeSection({ metric, league }: { metric: Metric; league?: string }) {
  const overview = useQuery({
    queryKey: ["reforge", metric, league],
    queryFn: () => api.get<ReforgeAdvice[]>(`/reforge${qs({ metric, league })}`),
  });
  const [open, setOpen] = useState<string | null>(null);
  const rows = overview.data ?? [];
  const ready = rows.filter((r) => !r.blocked);
  const blocked = rows.filter((r) => r.blocked);
  return (
    <div className="space-y-3">
      <p className="max-w-3xl text-sm text-ink-400">
        Reforging replaces <b>one</b> modifier you mark on a rare, any of its prefixes or suffixes, with a random new one. The new one is
        fractured, so it stays for good, and an item can be reforged only once. A modifier with two lines counts as one.
      </p>
      <ErrorText error={overview.error} />
      {overview.isLoading && <p className="text-sm text-ink-400">Measuring every modifier that can roll on your gear…</p>}
      {ready.map((r) => (
        <ReforgeCard key={r.slot} data={r} worn open={open === r.slot} onToggle={() => setOpen(open === r.slot ? null : r.slot)} />
      ))}
      {overview.data && !ready.length && <p className="text-sm text-ink-400">Nothing you wear can be reforged.</p>}
      {blocked.length > 0 && (
        <div className="panel px-4 py-3 text-sm">
          <div className="label mb-1">Can't be reforged</div>
          <ul className="space-y-0.5 text-ink-400">
            {blocked.map((r) => <li key={r.slot}><span className="text-ink-200">{r.slot}</span>: {r.blocked}</li>)}
          </ul>
        </div>
      )}
      <PastedItem metric={metric} />
      <details className="panel px-4 py-3 text-sm">
        <summary className="cursor-pointer text-ink-200">What the numbers mean</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-400">
          <li>Odds count every tier that can roll as equally likely, because PoB has no spawn weights for 1.0. The best tiers are usually rarer in game, so expect a bit less.</li>
          <li>Gains use average rolls and your Config settings. Modifiers PoB can't read count as zero.</li>
          <li>Greater and Perfect Forgemarks only roll modifiers of at least level 35 and 50. One guide gives those floors, and they match Greater and Perfect Exalted Orbs.</li>
          <li>The Forgemaster's Bench is the old Reforging Bench: three rares of the same base give one new rare, at the lowest item level of the three. One Ruby, one Emerald and one Sapphire give a Diamond.</li>
        </ul>
      </details>
    </div>
  );
}

function PastedItem({ metric }: { metric: Metric }) {
  const slots = useSlots();
  const [text, setText] = useState("");
  const [slot, setSlot] = useState("");
  const parse = useMutation({
    mutationFn: () => api.post<ReforgeAdvice>("/reforge/item", { text, slot: slot || undefined, metric }),
  });
  return (
    <details className="panel px-4 py-3">
      <summary className="cursor-pointer text-sm text-ink-200">Check an item from your stash or the trade site</summary>
      <div className="mt-3 space-y-2">
        <textarea className="input h-40 font-mono text-xs" aria-label="Item text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste item text (Ctrl+C in game)…" />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select className="input w-auto" aria-label="Slot" value={slot} onChange={(e) => setSlot(e.target.value)}>
            <option value="">Usual slot</option>
            {slots.data?.filter((s) => !/Flask|Charm|Jewel Socket/.test(s)).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn btn-primary" disabled={!text.trim() || parse.isPending} onClick={() => parse.mutate()}>
            <Hammer size={14} /> {parse.isPending ? "Measuring…" : "Should I reforge it?"}
          </button>
        </div>
        <ErrorText error={parse.error} />
        {parse.data && (parse.data.blocked ? <p className="text-sm text-rare">{parse.data.blocked}.</p> : <ReforgeCard data={parse.data} open />)}
      </div>
    </details>
  );
}

function ReforgeCard({ data, open, onToggle, worn }: { data: ReforgeAdvice; open: boolean; onToggle?: () => void; worn?: boolean }) {
  const pick = data.recommended?.[0];
  const others = data.alternatives ?? [];
  return (
    <div className="panel">
      <button className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left" onClick={onToggle} disabled={!onToggle} aria-expanded={open}>
        {onToggle && (open ? <ChevronDown size={14} className="text-ink-400" /> : <ChevronRight size={14} className="text-ink-400" />)}
        <span className="w-28 shrink-0 text-sm text-ink-400">{data.slot}</span>
        <ItemArt item={data.item} size={28} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm text-rare">{data.item.name}</span>
        {pick ? (
          <span className="text-sm"><span className="text-ink-400">mark {pick.type === "Suffix" ? "a suffix" : "a prefix"}: </span><span className="text-good">{pct(data.gain ?? 0)} on average</span><span className="text-ink-400"> · {share(data.better ?? 0)} chance it's better</span></span>
        ) : <span className="text-sm text-ink-400">leave as it is</span>}
      </button>
      {open && (
        <div className="space-y-4 border-t border-ink-700 px-4 py-3">
          {pick ? (
            <div>
              <div className="label mb-1.5">Mark this {pick.type === "Suffix" ? "suffix" : "prefix"}, then reforge</div>
              <PickLine pick={pick} prices={data.prices} />
              {others.length > 0 && (
                <>
                  <div className="label mb-1 mt-3">Or instead</div>
                  <ul className="space-y-1">{others.map((p) => <li key={p.row}><PickLine pick={p} prices={data.prices} muted /></li>)}</ul>
                </>
              )}
            </div>
          ) : <p className="text-sm text-ink-400">Every modifier here is worth more than a random one on average. Keep the item, or replace it.</p>}
          <ul className="space-y-3">
            {data.mods?.map((m) => <ModRow key={m.indexes.join()} mod={m} data={data} worn={worn} />)}
          </ul>
          <div className="space-y-1 text-xs text-ink-400">
            {data.itemLevelAssumed && <p>No item level on this item, so {data.itemLevel} is assumed.</p>}
            {data.bloodvials?.length ? (
              <p>
                {data.bloodvials.map((v) => `${v}${data.prices?.[v] ? ` (${data.prices[v]})` : ""}`).join(" or ")} replaces a suffix with a special
                Bloodforged modifier instead. PoB has no data for those, so they aren't measured.
              </p>
            ) : null}
            {data.recycle && (
              <p>
                Three spare rare {data.recycle.baseName}s at the Forgemaster's Bench: about {share(data.recycle.chance)} chance that the new one beats this item.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PickLine({ pick, prices, muted }: { pick: ReforgePick; prices?: Record<string, string>; muted?: boolean }) {
  return (
    <div className={`flex flex-wrap items-baseline gap-x-2 text-sm ${muted ? "opacity-80" : ""}`}>
      <span className="text-magic">{pick.lines.join(" / ")}</span>
      <span className="text-ink-400">with</span>
      <span className="text-gold-soft">{pick.material}</span>
      {prices?.[pick.material] && <span className="text-xs text-ink-400">({prices[pick.material]})</span>}
      <span className="ml-auto text-xs">
        <span className={tone(pick.average)}>{pct(pick.average)} on average</span>
        <span className="text-ink-400"> · {share(pick.better)} chance it's better{pick.worst < -0.05 ? ` · at worst ${pct(pick.worst)}` : ""}</span>
      </span>
    </div>
  );
}

function ModRow({ mod, data, worn }: { mod: ReforgeMod; data: ReforgeAdvice; worn?: boolean }) {
  const [open, setOpen] = useState(false);
  const option = mod.options?.find((o) => o.material === mod.best) ?? mod.options?.[0];
  return (
    <li className="text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="w-12 shrink-0 text-[11px] uppercase text-ink-400">{mod.type ?? ""}</span>
        <span className="min-w-0 flex-1 text-magic">{mod.lines.join(" / ")}</span>
        {mod.worth !== undefined && <span className="text-xs text-ink-400">worth <span className={tone(mod.worth)}>{pct(mod.worth)}</span></span>}
        {option && <span className="w-40 text-right text-xs">reforged <span className={tone(option.average)}>{pct(option.average)}</span></span>}
        {mod.options?.length ? <button className="text-xs text-gold hover:underline" onClick={() => setOpen((o) => !o)}>{open ? "Less" : "Odds"}</button> : null}
      </div>
      {mod.requirement && <p className="pl-14 text-xs text-gold-soft">Keep it: your gear or gems need its {mod.requirement}.</p>}
      {mod.note && <p className="pl-14 text-xs text-ink-400">{mod.note}.</p>}
      {mod.upgrade && (
        <p className="pl-14 text-xs text-ink-400">
          {mod.upgrade.material} raises it one tier to <span className="text-magic">{mod.upgrade.lines.join(" / ")}</span> (<span className={tone(mod.upgrade.gain)}>{pct(mod.upgrade.gain)}</span>).
        </p>
      )}
      {open && (
        <div className="mt-2 grid gap-3 pl-14 md:grid-cols-2">
          <table className="text-xs">
            <thead className="text-left text-ink-400"><tr><th className="font-normal">Material</th><th className="font-normal">Average</th><th className="font-normal">Better</th><th className="font-normal">Price</th></tr></thead>
            <tbody>
              {mod.options!.map((o) => (
                <tr key={o.material}>
                  <td className="pr-3 text-gold-soft">{o.material}</td>
                  <td className={`pr-3 tabular-nums ${tone(o.average)}`}>{pct(o.average)}</td>
                  <td className="pr-3 tabular-nums text-ink-200">{share(o.better)}</td>
                  <td className="text-ink-400">{data.prices?.[o.material] ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {option && <Outcomes outcomes={option.best} mod={mod} slot={worn ? data.slot : undefined} />}
        </div>
      )}
    </li>
  );
}

function Outcomes({ outcomes, mod, slot }: { outcomes: ReforgeOutcome[]; mod: ReforgeMod; slot?: string }) {
  const apply = useBuildMutation((id: string) => api.post("/reforge/apply", { slot, changes: [{ indexes: mod.indexes, id }] }));
  if (!outcomes.length) return <p className="text-xs text-ink-400">Nothing that can roll beats it.</p>;
  return (
    <div className="text-xs">
      <div className="label mb-1">Best outcomes</div>
      <ul className="space-y-1">
        {outcomes.map((o) => (
          <li key={o.id} className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 text-magic">{o.lines.join(" / ")}</span>
            <span className={tone(o.gain)}>{pct(o.gain)}</span>
            {slot && (
              <button className="text-gold hover:underline" disabled={apply.isPending} onClick={() => apply.mutate(o.id)}
                title="Put this result on your item in the planner. Undo brings the old item back.">
                <FlaskConical size={12} className="inline" /> Try
              </button>
            )}
          </li>
        ))}
      </ul>
      <ErrorText error={apply.error} />
    </div>
  );
}
