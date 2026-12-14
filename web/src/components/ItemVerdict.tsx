import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, MinusCircle, XCircle } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { api } from "../api/client";
import type { ItemCheck, ItemExplain, ItemExplainLine } from "../api/types";
import { ErrorText } from "./ErrorText";
import { fmtNum } from "./format";

const STYLE = {
  upgrade: { icon: <CheckCircle2 size={18} />, color: "text-good", border: "border-l-good", label: "Upgrade" },
  sidegrade: { icon: <MinusCircle size={18} />, color: "text-rare", border: "border-l-rare", label: "Sidegrade" },
  downgrade: { icon: <XCircle size={18} />, color: "text-bad", border: "border-l-bad", label: "Downgrade" },
};

const DEFENCE_LABELS: Record<string, string> = {
  TotalEHP: "Effective HP", Life: "Life", EnergyShield: "Energy Shield", Mana: "Mana",
  FireResist: "Fire res", ColdResist: "Cold res", LightningResist: "Lightning res", ChaosResist: "Chaos res",
  PhysicalMaximumHitTaken: "Phys max hit", LifeRegenRecovery: "Life regen",
};

const signed = (v: number, digits = 1) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;

function Lines({ rows, empty }: { rows: ItemExplainLine[]; empty: string }) {
  if (!rows.length) return <p className="text-xs text-ink-400">{empty}</p>;
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.kind + r.text} className="flex items-baseline gap-2">
          <span className={`min-w-0 flex-1 ${r.kind === "implicit" || r.kind === "enchant" || r.kind === "rune" ? "italic text-ink-400" : "text-magic"}`}>{r.text}</span>
          <span className="shrink-0 tabular-nums text-ink-200">{r.percent.toFixed(1)}%</span>
        </li>
      ))}
    </ul>
  );
}

/** Why a skill's damage changes: the lines carrying it, what the new item brings back, and the stats that moved. */
function ExplainPanel({ check, group }: { check: ItemCheck; group: number }) {
  const explain = useMutation({
    mutationFn: () => api.post<ItemExplain>("/items/explain", { text: check.itemText, slot: check.slot, group }),
  });
  useEffect(() => { explain.mutate(); }, [check.itemText, check.slot, group]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = explain.data;
  const drop = d && d.percent !== undefined && d.percent < 0;
  return (
    <div className="space-y-3 rounded border border-ink-700 bg-ink-900 p-3 text-[13px]">
      <ErrorText error={explain.error} />
      {explain.isPending && <p className="text-ink-400">Measuring each mod line…</p>}
      {d && (
        <>
          <p className="text-ink-200">
            {d.skill}: {fmtNum(d.before)} → {fmtNum(d.after)}{d.percent !== undefined && d.percent !== null ? ` (${signed(d.percent)})` : ""}
            {d.totemsBefore !== undefined && d.totemsAfter !== undefined && d.totemsBefore !== d.totemsAfter ? `, totems ${d.totemsBefore} → ${d.totemsAfter}` : ""}
          </p>
          {d.approximate && (
            <p className="text-xs text-rare"><AlertTriangle size={12} className="mr-1 inline" />PoB couldn’t rebuild one of these items exactly, so the line shares below are approximate.</p>
          )}
          <div>
            <div className="label mb-1">{drop ? "What you lose from" : "Damage carried by"} {d.replaces ?? "the current item"}</div>
            <Lines rows={d.lost} empty="None of its lines changes this skill’s damage." />
          </div>
          <div>
            <div className="label mb-1">What {d.item} brings to this skill</div>
            <Lines rows={d.gained} empty="None of its lines changes this skill’s damage." />
          </div>
          {d.moved.length > 0 && (
            <div>
              <div className="label mb-1">What changed in the skill</div>
              <table className="w-full">
                <tbody>
                  {d.moved.map((m) => (
                    <tr key={m.key}>
                      <td className="pr-2 text-ink-200">{m.label}</td>
                      <td className="pr-2 text-right tabular-nums text-ink-400">{fmtNum(m.before)}{m.pct ? "%" : ""} → {fmtNum(m.after)}{m.pct ? "%" : ""}</td>
                      <td className={`w-16 text-right tabular-nums ${m.percent < 0 ? "text-bad" : "text-good"}`}>{signed(m.percent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-ink-400">
            Each line is measured alone: its percentage is how much of the skill’s damage disappears if just that line is removed. Damage multiplies, so shares overlap and don’t add up to the total.
          </p>
        </>
      )}
    </div>
  );
}

const changed = (v: { before: number; after: number }) => Math.round(v.before) !== Math.round(v.after);
const tone = (v: number) => (v > 0.05 ? "text-good" : v < -0.05 ? "text-bad" : "text-ink-400");

/** The ring slots side by side: what the new ring would do in each, on the same rows so they can be read across. */
function SlotChoice({ check, selected, onSelect }: { check: ItemCheck; selected: string; onSelect: (c: ItemCheck) => void }) {
  const slots = check.slots ?? [];
  const keys = Object.keys(DEFENCE_LABELS).filter((k) => k !== "TotalEHP" && slots.some((s) => s.defence[k] && changed(s.defence[k])));
  const spirit = slots.some((s) => s.budget.after.spirit !== s.budget.before.spirit);
  return (
    <div className="space-y-2">
      {check.advice && <p className="text-sm font-semibold text-ink-200">{check.advice}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {slots.map((s) => {
          const st = STYLE[s.verdict];
          const active = s.slot === selected;
          const diffs = keys.map((k) => ({ label: DEFENCE_LABELS[k], v: s.defence[k] }));
          if (spirit) diffs.push({ label: "Spirit", v: { before: s.budget.before.spirit, after: s.budget.after.spirit } });
          return (
            <button key={s.slot} type="button" aria-pressed={active} onClick={() => onSelect(s)} title={`Show the full result for ${s.slot}`}
              className={`flex flex-col rounded border p-2.5 text-left text-[13px] ${active ? "border-gold bg-ink-800" : "border-ink-700 bg-ink-850 hover:border-gold/50"}`}>
              <span className="flex w-full items-center justify-between gap-2">
                <span className="label">{s.slot}</span>
                <span className={`flex items-center gap-1 font-semibold ${st.color}`}>{st.icon} {st.label}</span>
              </span>
              <span className="mt-1 text-ink-200">{s.replaces ? `Replaces ${s.replaces}` : "Empty now"}</span>
              <span className="mt-1.5 block w-full space-y-0.5 tabular-nums">
                <span className="flex justify-between"><span className="text-ink-400">DPS</span><span className={tone(s.dpsPercent)}>{signed(s.dpsPercent)}</span></span>
                <span className="flex justify-between"><span className="text-ink-400">Effective HP</span><span className={tone(s.ehpPercent)}>{signed(s.ehpPercent)}</span></span>
                {diffs.map(({ label, v }) => (
                  <span key={label} className="flex justify-between">
                    <span className="text-ink-400">{label}</span>
                    <span className={changed(v) ? tone(v.after - v.before) : "text-ink-400"}>{changed(v) ? `${v.after > v.before ? "+" : ""}${fmtNum(v.after - v.before)}` : "same"}</span>
                  </span>
                ))}
              </span>
              {s.warnings.length > 0 && (
                <span className="mt-1.5 flex items-center gap-1 text-bad"><AlertTriangle size={13} /> {s.warnings.length} warning{s.warnings.length === 1 ? "" : "s"}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** "Check before you buy" result. A ring is shown for every ring slot at once; `onSlot` reports the one looked at. */
export function ItemVerdict({ check, onSlot }: { check: ItemCheck; onSlot?: (check: ItemCheck) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [check]);
  if (!check.slots || check.slots.length < 2) return <SlotVerdict check={check} />;
  const shown = check.slots.find((s) => s.slot === (picked ?? check.slot)) ?? check;
  return (
    <div className="space-y-2">
      <SlotChoice check={check} selected={shown.slot} onSelect={(s) => { setPicked(s.slot); onSlot?.(s); }} />
      <SlotVerdict key={shown.slot} check={{ ...shown, itemText: check.itemText }} />
    </div>
  );
}

/** One slot's verdict, warnings (Spirit, totems, requirements, lost skills) and every damage skill. */
function SlotVerdict({ check }: { check: ItemCheck }) {
  const [open, setOpen] = useState<number | null>(null);
  const canExplain = !!check.itemText;
  const st = STYLE[check.verdict];
  const changedDefence = Object.entries(check.defence).filter(([, v]) => changed(v));
  return (
    <div className={`rounded border border-ink-700 border-l-4 ${st.border} bg-ink-850 p-3 text-sm`}>
      <div className={`flex items-center gap-2 font-semibold ${st.color}`}>
        {st.icon} {st.label}
        <span className="font-normal text-ink-400">in {check.slot}{check.replaces ? `, replacing ${check.replaces}` : ""}</span>
      </div>
      {check.warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {check.warnings.map((w) => (
            <li key={w} className="flex gap-1.5 text-bad"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {w}</li>
          ))}
        </ul>
      )}
      <table className="mt-2 w-full text-[13px]">
        <tbody>
          {check.skills.map((s) => (
            <Fragment key={s.group}>
            <tr className={`border-t border-ink-800 ${canExplain && !s.lost ? "cursor-pointer hover:bg-ink-800/40" : ""}`}
              onClick={canExplain && !s.lost ? () => setOpen(open === s.group ? null : s.group) : undefined}
              title={canExplain && !s.lost ? "Click to see why this skill's damage changes" : undefined}>
              <td className="py-1 pr-2">
                {canExplain && !s.lost && (open === s.group ? <ChevronDown size={12} className="mr-1 inline text-ink-400" /> : <ChevronRight size={12} className="mr-1 inline text-ink-400" />)}
                <span className={s.isMain ? "text-gold-soft" : "text-ink-200"}>{s.name}</span>
                {s.isMain && <span className="ml-1 text-xs text-ink-400">main</span>}
                {s.totemsBefore !== undefined && (
                  <span className={`ml-1 text-xs ${s.totemsAfter !== undefined && s.totemsAfter < s.totemsBefore ? "text-bad" : "text-ink-400"}`}>
                    {s.totemsBefore}{s.totemsAfter !== undefined && s.totemsAfter !== s.totemsBefore ? ` → ${s.totemsAfter}` : ""} totem{(s.totemsAfter ?? s.totemsBefore) === 1 ? "" : "s"}
                  </span>
                )}
              </td>
              <td className="py-1 pr-2 text-right tabular-nums text-ink-400">{fmtNum(s.before)} → {s.lost ? "lost" : fmtNum(s.after)}</td>
              <td className={`py-1 text-right tabular-nums ${s.lost || (s.percent ?? 0) < -0.5 ? "text-bad" : (s.percent ?? 0) > 0.5 ? "text-good" : "text-ink-400"}`}>
                {s.percent !== undefined && s.percent !== null ? `${s.percent > 0 ? "+" : ""}${s.percent.toFixed(1)}%` : ""}
              </td>
            </tr>
            {open === s.group && (
              <tr><td colSpan={3} className="pb-2"><ExplainPanel check={check} group={s.group} /></td></tr>
            )}
            </Fragment>
          ))}
          {changedDefence.map(([k, v]) => (
            <tr key={k} className="border-t border-ink-800">
              <td className="py-1 pr-2 text-ink-200">{DEFENCE_LABELS[k] ?? k}</td>
              <td className="py-1 pr-2 text-right tabular-nums text-ink-400">{fmtNum(v.before)} → {fmtNum(v.after)}</td>
              <td className={`py-1 text-right tabular-nums ${v.after >= v.before ? "text-good" : "text-bad"}`}>{v.after - v.before > 0 ? "+" : ""}{fmtNum(v.after - v.before)}</td>
            </tr>
          ))}
          <tr className="border-t border-ink-800">
            <td className="py-1 pr-2 text-ink-200">Spirit</td>
            <td className="py-1 pr-2 text-right tabular-nums text-ink-400">{fmtNum(check.budget.before.spirit)} → {fmtNum(check.budget.after.spirit)}</td>
            <td className={`py-1 text-right tabular-nums ${check.budget.after.spirit >= check.budget.before.spirit ? "text-ink-400" : "text-bad"}`}>
              {check.budget.after.spirit !== check.budget.before.spirit ? `${check.budget.after.spirit > check.budget.before.spirit ? "+" : ""}${fmtNum(check.budget.after.spirit - check.budget.before.spirit)}` : ""}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-xs text-ink-400">{check.caveat}</p>
    </div>
  );
}
