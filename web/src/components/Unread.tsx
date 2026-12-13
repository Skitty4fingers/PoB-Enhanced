import type { UnreadNode } from "../api/types";

const HINT = "PoB can't read these stats, so no number here includes them. Judge them by their text.";

/** Passives whose stats are missing from a measured change. */
export function UnreadNodes({ nodes }: { nodes?: UnreadNode[] }) {
  if (!nodes?.length) return null;
  return (
    <div className="mt-1 text-xs text-rare" title={HINT}>
      Not counted, PoB can't read it:
      <ul className="text-ink-400">
        {nodes.slice(0, 4).map((n) => <li key={n.id}>{n.name}: {n.lines.join("; ")}</li>)}
        {nodes.length > 4 && <li>and {nodes.length - 4} more</li>}
      </ul>
    </div>
  );
}

/** Short tag for table rows; the stats are in the tooltip. */
export function UnreadTag({ nodes }: { nodes?: UnreadNode[] }) {
  if (!nodes?.length) return null;
  return (
    <span className="ml-2 rounded bg-rare/15 px-1.5 text-xs text-rare"
      title={`${HINT}\n\n${nodes.map((n) => `${n.name}: ${n.lines.join("; ")}`).join("\n")}`}>
      partly measured
    </span>
  );
}
