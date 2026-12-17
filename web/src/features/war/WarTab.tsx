import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Castle, ExternalLink, RefreshCw, Skull } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { api, qs } from "../../api/client";
import { useBuildMutation } from "../../api/hooks";
import type { CastleInfo, CastleWar } from "../../api/types";
import { ErrorText } from "../../components/ErrorText";

const FACTION_COLOURS: Record<string, string> = { Ezomyte: "#d0675a", Maraketh: "#d9b25a", Karui: "#4fae9a" };
const colour = (faction: string | null) => (faction && FACTION_COLOURS[faction]) || "#7d8591";
const CELL = 28;

function held(hours: number | null) {
  if (hours === null) return "–";
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

function ago(iso: string | null) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
}

/** The atlas grid of castles, laid out by block, linked to their neighbours and coloured by faction. */
function WarMap({ castles, selected, onSelect }: { castles: CastleInfo[]; selected: number | null; onSelect: (i: number) => void }) {
  const byIndex = useMemo(() => new Map(castles.map((c) => [c.index, c])), [castles]);
  const xs = castles.map((c) => c.block_x);
  const ys = castles.map((c) => c.block_y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pos = (c: CastleInfo) => ({ x: (c.block_x - minX + 1) * CELL, y: (maxY - c.block_y + 1) * CELL });
  const maxCommanders = Math.max(1, ...castles.map((c) => c.commanders));
  const links: [CastleInfo, CastleInfo][] = [];
  for (const c of castles) for (const n of c.adjacent) if (n > c.index && byIndex.has(n)) links.push([c, byIndex.get(n)!]);

  return (
    <svg viewBox={`0 0 ${(maxX - minX + 2) * CELL} ${(maxY - minY + 2) * CELL}`} className="h-auto w-full" role="img" aria-label="Castle map">
      {links.map(([a, b]) => {
        const [p, q] = [pos(a), pos(b)];
        const enemy = a.faction !== b.faction;
        return <line key={`${a.index}-${b.index}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y}
          stroke={enemy ? "#e06a5a" : colour(a.faction)} strokeOpacity={enemy ? 0.55 : 0.3} strokeWidth={enemy ? 1.6 : 1}
          strokeDasharray={enemy ? "3 2" : undefined} />;
      })}
      {castles.map((c) => {
        const p = pos(c);
        const r = 5 + 7 * Math.sqrt(c.commanders / maxCommanders);
        return (
          <g key={c.index} onClick={() => onSelect(c.index)} className="cursor-pointer">
            <title>{`#${c.index} ${c.faction ?? "unclaimed"} · ${c.account ?? "no holder"} · ${c.commanders} commanders`}</title>
            {c.index === selected && <circle cx={p.x} cy={p.y} r={r + 5} fill="none" stroke="white" strokeWidth={1.5} />}
            {c.frontline && <circle cx={p.x} cy={p.y} r={r + 2.5} fill="none" stroke="#e06a5a" strokeOpacity={0.7} strokeWidth={1} />}
            <circle cx={p.x} cy={p.y} r={r} fill={colour(c.faction)} fillOpacity={0.35 + 0.65 * (c.relative_strength ?? 0)}
              stroke={colour(c.faction)} strokeWidth={1} />
            {c.flags.length > 0 && <circle cx={p.x + r} cy={p.y - r} r={3} fill="#ffff77" />}
          </g>
        );
      })}
    </svg>
  );
}

function CastlePanel({ castle, war, onSelect }: { castle: CastleInfo; war: CastleWar; onSelect: (i: number) => void }) {
  const [source, setSource] = useState("");
  const compare = useBuildMutation((s: string) => api.put("/compare", { source: s }));
  const area = castle.faction ? war.areas[castle.faction] : undefined;
  const pct = castle.relative_strength === null ? "–" : `${Math.round(castle.relative_strength * 100)}%`;
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (!source.trim()) return;
    compare.mutate(source.trim(), { onSuccess: () => { window.location.hash = "compare"; } });
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-full" style={{ background: colour(castle.faction) }} />
        <h3 className="text-base font-semibold text-ink-200">Castle #{castle.index}</h3>
        <span className="text-sm text-ink-400">{castle.faction ?? "Unclaimed"}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-ink-400">Holder</dt><dd className="truncate text-ink-200">{castle.account ?? "–"}</dd>
        <dt className="text-ink-400">Held for</dt><dd>{held(castle.held_hours)}</dd>
        <dt className="text-ink-400">Strength</dt><dd>{pct}</dd>
        <dt className="text-ink-400">Commanders</dt><dd>{castle.commanders}</dd>
        <dt className="text-ink-400">Flags</dt><dd>{castle.flags.length ? castle.flags.join(", ") : "–"}</dd>
      </dl>
      <div>
        <p className="label mb-1">Neighbours</p>
        <div className="flex flex-wrap gap-1">
          {castle.adjacent.map((n) => {
            const nb = war.castles.find((c) => c.index === n);
            return (
              <button key={n} className="btn px-2 py-0.5 text-xs" onClick={() => onSelect(n)}
                style={{ borderColor: colour(nb?.faction ?? null) }} title={nb?.account ?? undefined}>
                #{n}{castle.enemy_neighbours.includes(n) ? " ⚔" : ""}
              </button>
            );
          })}
        </div>
      </div>
      {area && (
        <div>
          <p className="label mb-1">{area.name} · level {area.level}</p>
          {area.bosses.length > 0 && <p className="flex items-center gap-1 text-sm text-ink-200"><Skull size={13} /> {area.bosses.join(", ")}</p>}
          {area.monsters.length > 0 && <p className="mt-1 text-xs text-ink-400">{area.monsters.join(" · ")}</p>}
        </div>
      )}
      {castle.account && castle.profiles && (
        <div className="space-y-2 border-t border-ink-700 pt-3">
          <p className="label">Holder's build</p>
          <div className="flex flex-wrap gap-2 text-sm">
            <a className="btn" href={castle.profiles.ninja} target="_blank" rel="noreferrer">poe.ninja profile <ExternalLink size={12} /></a>
            <a className="btn" href={castle.profiles.official} target="_blank" rel="noreferrer">pathofexile.com <ExternalLink size={12} /></a>
          </div>
          <p className="text-xs text-ink-400">
            To load one of their characters, open it on poe.ninja and press the Import to PoB bookmark (set up under Import).
            That replaces your live build, so save yours first. To compare instead, paste a share code or pobb.in link of
            their build:
          </p>
          <form className="flex gap-2" onSubmit={go}>
            <input className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Share code or pobb.in link" />
            <button className="btn btn-primary" disabled={compare.isPending || !source.trim()}><ArrowLeftRight size={14} /> Compare</button>
          </form>
          <ErrorText error={compare.error} />
        </div>
      )}
    </div>
  );
}

/** Conquerors of Wraeclast castle war, live from GGG's castles API. */
export function WarTab() {
  const [league, setLeague] = useState<string>("");
  const war = useQuery({
    queryKey: ["static", "castles", league],
    queryFn: () => api.get<CastleWar>(`/castles${qs({ league })}`),
    refetchInterval: 180_000,
  });
  const [selected, setSelected] = useState<number | null>(null);
  const w = war.data;
  const castle = w && selected !== null ? w.castles.find((c) => c.index === selected) : undefined;
  const contested = w ? w.summary.most_contested.map((i) => w.castles.find((c) => c.index === i)!).filter(Boolean) : [];

  return (
    <div className="space-y-4 p-4">
      <div className="panel flex flex-wrap items-center gap-3 p-3">
        <Castle size={16} className="text-gold-soft" />
        <span className="text-sm text-ink-200">Castle war{w ? ` · ${w.league}` : ""}</span>
        <select className="input w-auto" value={league} onChange={(e) => setLeague(e.target.value)} aria-label="League">
          <option value="">Current league</option>
          <option value="HC Conquerors of Wraeclast">HC Conquerors of Wraeclast</option>
        </select>
        {w && <span className="text-xs text-ink-400">updated {ago(w.updated)}</span>}
        <button className="btn btn-ghost ml-auto" onClick={() => war.refetch()} disabled={war.isFetching} aria-label="Refresh">
          <RefreshCw size={14} className={war.isFetching ? "animate-spin" : ""} />
        </button>
      </div>
      <ErrorText error={war.error} />
      {war.isLoading && <p className="text-sm text-ink-400">Loading the castle war…</p>}
      {w && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {Object.entries(w.summary.factions).map(([name, f]) => (
              <div key={name} className="panel p-3" style={{ borderColor: colour(name) }}>
                <p className="text-sm font-semibold" style={{ color: colour(name) }}>{name}</p>
                <p className="text-2xl text-ink-200">{f.castles} <span className="text-sm text-ink-400">castles</span></p>
                <p className="text-xs text-ink-400">{f.commanders} commanders · {f.frontline} on the front line</p>
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="panel p-2">
              <WarMap castles={w.castles} selected={selected} onSelect={setSelected} />
              <p className="px-2 pb-1 text-xs text-ink-400">
                Size: commanders. Brightness: relative strength. Red ring and dashed links: next to another faction. Yellow dot: flagged.
              </p>
            </div>
            <div className="panel p-4">
              {castle ? <CastlePanel castle={castle} war={w} onSelect={setSelected} /> : (
                <div className="space-y-3 text-sm">
                  <p className="text-ink-400">Pick a castle on the map.</p>
                  <div>
                    <p className="label mb-1">Most contested</p>
                    <ul className="space-y-1">
                      {contested.map((c) => (
                        <li key={c.index}>
                          <button className="text-left hover:text-gold-soft" onClick={() => setSelected(c.index)}>
                            <span style={{ color: colour(c.faction) }}>#{c.index}</span> {c.account} · {c.enemy_neighbours.length} enemy neighbours
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="label mb-1">Top holders</p>
                    <ul className="space-y-1">
                      {w.summary.top_holders.map((h) => <li key={h.account}>{h.account} · {h.castles}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
