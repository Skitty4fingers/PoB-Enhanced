import { useMutation } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../api/client";
import { useBuildMutation } from "../../api/hooks";
import type { AttributePath } from "../../api/types";

const COLORS: Record<string, string> = { Strength: "#f87171", Dexterity: "#4ade80", Intelligence: "#60a5fa" };
const WIDTH = 250, HEIGHT = 230;

interface At { x: number; y: number }

interface Allocation {
  ids: number[];
  weaponSet?: number;
  /** Where the click was, for the picker. */
  at: At;
  done?: () => void;
}

type Picking = AttributePath & Allocation;

/** Beside the click, on the side with room for it. */
const place = (p: number, size: number, room: number) =>
  Math.max(8, Math.min(p + 16 + size > room ? p - 16 - size : p + 16, room - size - 8));

/** +5 Str/Dex/Int buttons next to the cursor. S, D and I pick as well, as in Path of Building. */
function AttributePicker({ path, at, busy, onPick, onRefund, onClose }: {
  path: AttributePath; at: At; busy: boolean; onPick: (attribute: string) => void; onRefund?: () => void; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.ctrlKey || e.metaKey || e.altKey || busy) return;
      const option = path.options.find((o) => o.name[0].toLowerCase() === e.key.toLowerCase());
      if (option) onPick(option.name);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const many = path.nodes.length > 1;
  return (
    <div className="fixed inset-0 z-50" onMouseDown={onClose}>
      <div role="dialog" aria-label="Choose an attribute" className="panel absolute p-3 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}
        style={{ width: WIDTH, left: place(at.x, WIDTH, window.innerWidth), top: Math.max(8, Math.min(at.y - 20, window.innerHeight - HEIGHT - 8)) }}>
        <div className="text-sm font-semibold text-gold-soft">
          {onRefund ? "Change this attribute" : many ? `${path.nodes.length} attribute passives on the way` : "Which attribute did you take?"}
        </div>
        <div className="mt-2 space-y-1.5">
          {path.options.map((o, i) => (
            <button key={o.name} autoFocus={path.current ? o.name === path.current : i === 0} disabled={busy} aria-pressed={o.name === path.current}
              className={`btn w-full ${o.name === path.current ? "border-gold bg-ink-700" : ""}`} onClick={() => onPick(o.name)}>
              <span style={{ color: COLORS[o.name] }}>{many ? "All " : ""}+5 {o.name}</span>
              {o.value !== undefined && (
                <span className={`ml-auto text-xs ${o.value < (o.required ?? 0) ? "text-bad" : "text-ink-400"}`} title="What you have / what your gear and gems need">
                  {o.value}/{o.required ?? 0}
                </span>
              )}
            </button>
          ))}
        </div>
        {many && <p className="mt-2 text-xs text-ink-400">To mix them, pick one for all, then click a passive to change it.</p>}
        {onRefund && <button className="btn mt-3 w-full" disabled={busy} onClick={onRefund}>Refund this passive</button>}
      </div>
    </div>
  );
}

/**
 * Allocate passives, asking first which attribute to take when the path has +5 attribute nodes (PoB would silently
 * make them Strength). Render `picker` once in the component that uses this.
 */
export function useAllocate() {
  const [picking, setPicking] = useState<Picking | null>(null);
  const allocate = useBuildMutation((v: Allocation & { attribute?: string }) =>
    api.post<{ failedReasons?: Record<string, string> }>("/tree/allocate", { ids: v.ids, weapon_set: v.weaponSet ?? 0, attribute: v.attribute }));
  const take = (v: Allocation, attribute?: string) =>
    allocate.mutate({ ...v, attribute }, { onSuccess: () => { setPicking(null); v.done?.(); } });
  const change = useBuildMutation((v: { id: number; attribute: string }) => api.post("/tree/attributes", { changes: [v] }));
  const refund = useBuildMutation((id: number) => api.post("/tree/deallocate", { ids: [id] }));
  // Only asks the server, so unlike the others it doesn't refresh the build.
  const ask = useMutation({
    mutationFn: (v: Allocation) => api.post<AttributePath>("/tree/attribute-path", { ids: v.ids }),
    onSuccess: (path, v) => (path.nodes.length ? setPicking({ ...path, ...v }) : take(v)),
  });
  const close = () => setPicking(null);
  const editing = picking?.current !== undefined;
  const picker: ReactNode = picking && (
    <AttributePicker path={picking} at={picking.at} busy={allocate.isPending || change.isPending || refund.isPending} onClose={close}
      onPick={(attribute) => editing
        ? change.mutate({ id: picking.ids[0], attribute }, { onSuccess: close })
        : take(picking, attribute)}
      onRefund={editing ? () => refund.mutate(picking.ids[0], { onSuccess: close }) : undefined} />
  );
  return {
    allocate: (v: Allocation) => ask.mutate(v),
    /** Change or refund an attribute node that is already allocated. */
    edit: (id: number, at: At) => ask.mutate({ ids: [id], at }),
    isPending: allocate.isPending || change.isPending || refund.isPending || ask.isPending,
    error: allocate.error ?? change.error ?? refund.error ?? ask.error,
    failedReasons: allocate.data?.failedReasons,
    picker,
  };
}
