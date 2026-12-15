import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useBuildMutation } from "../api/hooks";
import type { PointsStatus } from "../api/types";
import { ErrorText } from "./ErrorText";

/** Spent / owned passive and ascendancy points in the header; click to say how many the character really has. */
export function PointsEditor({ points }: { points: PointsStatus }) {
  const [open, setOpen] = useState(false);
  const [passive, setPassive] = useState("");
  const [asc, setAsc] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const save = useBuildMutation((body: { passive?: number; ascendancy?: number; clear?: boolean }) => api.put("/tree/points", body));
  const { passive: p, ascendancy: a } = points;
  useEffect(() => {
    if (!open) return;
    setPassive(String(p.available));
    setAsc(String(a.available));
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const free = (f: number) => (f > 0 ? <span className="text-good"> · {f} free</span> : f < 0 ? <span className="text-bad"> · {-f} too many</span> : null);
  return (
    <div ref={box} className="relative">
      <button className="flex gap-4 text-ink-400 hover:text-ink-200" onClick={() => setOpen((o) => !o)}
        title={p.known ? "Points this character has (from your import or set by you). Click to change." : "PoB's estimate assumes every quest that gives points is done. Click to set what you have."}>
        <span>Passives <span className="text-ink-200 tabular-nums">{p.used}{p.known ? ` / ${p.available}` : ""}</span>{p.known ? free(p.free) : null}</span>
        <span>Ascendancy <span className="text-ink-200 tabular-nums">{a.used}{a.known ? ` / ${a.available}` : ""}</span>{a.known ? free(a.free) : null}</span>
      </button>
      {open && (
        <form className="panel absolute left-0 top-full z-30 mt-2 w-72 space-y-2 p-3 text-sm shadow-xl"
          onSubmit={(e) => { e.preventDefault(); save.mutate({ passive: Number(passive) || 0, ascendancy: Number(asc) || 0 }, { onSuccess: () => setOpen(false) }); }}>
          <div className="label">Points your character has</div>
          <label className="flex items-center justify-between gap-2 text-ink-200">
            Passive points
            <input className="input w-20 text-right tabular-nums" inputMode="numeric" value={passive} onChange={(e) => setPassive(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="flex items-center justify-between gap-2 text-ink-200">
            Ascendancy points
            <input className="input w-20 text-right tabular-nums" inputMode="numeric" value={asc} onChange={(e) => setAsc(e.target.value.replace(/\D/g, ""))} />
          </label>
          <p className="text-xs text-ink-400">
            {p.known ? "Recorded when you imported the character, or set here." : `PoB guesses ${p.available} passive points at level ${points.level}, counting every quest that gives them.`}{" "}
            The advisor only spends ascendancy points you have. Levels gained later add one passive point each.
          </p>
          <ErrorText error={save.error} />
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={save.isPending}>Save</button>
            {(p.known || a.known) && (
              <button type="button" className="btn" disabled={save.isPending} onClick={() => save.mutate({ clear: true }, { onSuccess: () => setOpen(false) })}>Use PoB's estimate</button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
