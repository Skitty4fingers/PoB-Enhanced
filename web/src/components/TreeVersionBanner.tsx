import { History, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client";
import { useBuildMutation } from "../api/hooks";
import type { BuildInfo, ConvertedPassive, TreeConversion } from "../api/types";
import { ErrorText } from "./ErrorText";
import { Modal } from "./Modal";

const version = (v: string) => v.replace("_", ".");

/** Shown on every tab while the build still uses an older passive tree. */
export function TreeVersionBanner({ info }: { info?: BuildInfo }) {
  const [result, setResult] = useState<TreeConversion | null>(null);
  const convert = useBuildMutation(() => api.post<{ conversion: TreeConversion }>("/tree/convert"));
  const undo = useBuildMutation(() => api.post("/history/undo"));
  const outdated = info?.latestTreeVersion && info.treeVersion !== info.latestTreeVersion;
  return (
    <>
      {outdated && (
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-700 bg-ink-900 px-4 py-2 text-sm">
          <TriangleAlert size={15} className="shrink-0 text-rare" />
          <span className="min-w-0 flex-1 text-ink-200">
            This build uses the {version(info.treeVersion)} passive tree. The game is on {version(info.latestTreeVersion!)}.
          </span>
          <button className="btn btn-primary" disabled={convert.isPending}
            onClick={() => convert.mutate(undefined, { onSuccess: (r) => setResult(r.conversion) })}>
            {convert.isPending ? "Converting…" : `Convert to ${version(info.latestTreeVersion!)}`}
          </button>
          <ErrorText error={convert.error} />
        </div>
      )}
      {result && (
        <Modal title={`Converted to the ${version(result.to)} tree`} onClose={() => setResult(null)} wide>
          <ConversionResult result={result} />
          <ErrorText error={undo.error} />
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn" disabled={undo.isPending} onClick={() => undo.mutate(undefined, { onSuccess: () => setResult(null) })}>
              <History size={14} /> Undo conversion
            </button>
            <button className="btn btn-primary" onClick={() => setResult(null)}>Keep it</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function ConversionResult({ result }: { result: TreeConversion }) {
  const lost = result.removed.length + result.unlinked.length;
  return (
    <div className="max-h-[60vh] space-y-4 overflow-y-auto text-sm">
      <p className="text-ink-200">
        {result.kept} passives kept{lost ? `, ${lost} lost` : ""}{result.changed.length ? `, ${result.changed.length} with different stats` : ""}.
        {lost ? " The lost points are free to spend again." : ""}
      </p>
      {result.classChanged && <p className="text-rare">Class changed: {result.classChanged}</p>}
      <PassiveList title="No longer on the tree" rows={result.removed} />
      <PassiveList title="No longer connected to your start" rows={result.unlinked} />
      {result.jewels.length > 0 && (
        <div>
          <div className="label mb-1">Jewels that lost their socket</div>
          <p className="text-ink-200">{result.jewels.join(", ")}</p>
        </div>
      )}
      {result.changed.length > 0 && (
        <div>
          <div className="label mb-1">Different stats now</div>
          <ul className="space-y-2">
            {result.changed.map((c) => (
              <li key={c.id}>
                <div className="text-gold-soft">{c.name}{c.newName ? ` → ${c.newName}` : ""}</div>
                <div className="grid gap-x-4 text-[13px] sm:grid-cols-2">
                  <div className="whitespace-pre-line text-ink-400">{c.before || "No stats"}</div>
                  <div className="whitespace-pre-line text-magic">{c.after || "No stats"}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Names with counts, notables first: "Attack Speed ×4". */
function PassiveList({ title, rows }: { title: string; rows: ConvertedPassive[] }) {
  if (!rows.length) return null;
  const counts = new Map<string, { n: number; big: boolean }>();
  for (const r of rows) {
    const name = r.name ?? `Node ${r.id}`;
    const entry = counts.get(name) ?? { n: 0, big: r.type !== "Normal" };
    counts.set(name, { n: entry.n + 1, big: entry.big });
  }
  const sorted = [...counts].sort((a, b) => Number(b[1].big) - Number(a[1].big));
  return (
    <div>
      <div className="label mb-1">{title}</div>
      <p className="text-ink-400">
        {sorted.map(([name, { n, big }], i) => (
          <span key={name}>{i ? ", " : ""}<span className={big ? "text-gold-soft" : ""}>{name}{n > 1 ? ` ×${n}` : ""}</span></span>
        ))}
      </p>
    </div>
  );
}
