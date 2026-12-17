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

/** Art extracted from the game into the server's data folder (none in public builds): name -> URL when present. */
type Art = (name: string) => string | undefined;
const artFrom = (files: string[] | undefined): Art => {
  const have = new Set(files ?? []);
  return (name) => (have.has(name) ? `/api/castles/art/${name}` : undefined);
};
const isBloodMoon = (flag: string) => /blood/i.test(flag);
const isAttack = (flag: string) => /attack/i.test(flag);
const TERRITORY_REACH = 3.2; // blocks: farther than this from every castle is no one's land

/** The atlas grid of castles, laid out by block: faction territories, neighbour links and castle markers. */
function WarMap({ castles, selected, onSelect, art }: { castles: CastleInfo[]; selected: number | null; onSelect: (i: number) => void; art: Art }) {
  const byIndex = useMemo(() => new Map(castles.map((c) => [c.index, c])), [castles]);
  const xs = castles.map((c) => c.block_x);
  const ys = castles.map((c) => c.block_y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pos = (c: CastleInfo) => ({ x: (c.block_x - minX + 1) * CELL, y: (maxY - c.block_y + 1) * CELL });
  const maxCommanders = Math.max(1, ...castles.map((c) => c.commanders));
  const links: [CastleInfo, CastleInfo][] = [];
  for (const c of castles) for (const n of c.adjacent) if (n > c.index && byIndex.has(n)) links.push([c, byIndex.get(n)!]);
  const castleIcon = art("castle.webp");
  const moonIcon = art("bloodmoon.webp");

  // Each grid block belongs to the faction of its nearest castle (within reach); borders where owners change.
  const territory = useMemo(() => {
    const owner = new Map<string, string>();
    for (let bx = minX - 1; bx <= maxX + 1; bx++) {
      for (let by = minY - 1; by <= maxY + 1; by++) {
        let best: CastleInfo | null = null;
        let bestD = TERRITORY_REACH ** 2;
        for (const c of castles) {
          const d = (c.block_x - bx) ** 2 + (c.block_y - by) ** 2;
          if (d < bestD) { bestD = d; best = c; }
        }
        if (best?.faction) owner.set(`${bx},${by}`, best.faction);
      }
    }
    const cells: { x: number; y: number; faction: string }[] = [];
    const borders: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const at = (bx: number, by: number) => ({ x: (bx - minX + 0.5) * CELL, y: (maxY - by + 0.5) * CELL });
    for (const [key, faction] of owner) {
      const [bx, by] = key.split(",").map(Number);
      const p = at(bx, by);
      cells.push({ x: p.x, y: p.y, faction });
      const right = owner.get(`${bx + 1},${by}`);
      if (right && right !== faction) borders.push({ x1: p.x + CELL, y1: p.y, x2: p.x + CELL, y2: p.y + CELL });
      const below = owner.get(`${bx},${by - 1}`);
      if (below && below !== faction) borders.push({ x1: p.x, y1: p.y + CELL, x2: p.x + CELL, y2: p.y + CELL });
    }
    return { cells, borders };
  }, [castles, minX, maxX, minY, maxY]);

  return (
    <svg viewBox={`0 0 ${(maxX - minX + 2) * CELL} ${(maxY - minY + 2) * CELL}`} className="h-auto w-full" role="img" aria-label="Castle map">
      <g aria-hidden>
        {territory.cells.map((t) => (
          <rect key={`${t.x},${t.y}`} x={t.x} y={t.y} width={CELL} height={CELL} fill={colour(t.faction)} fillOpacity={0.1} />
        ))}
        {territory.borders.map((b, i) => (
          <line key={i} {...b} stroke="#c9ced6" strokeOpacity={0.35} strokeWidth={1} />
        ))}
      </g>
      {links.map(([a, b]) => {
        const [p, q] = [pos(a), pos(b)];
        const enemy = a.faction !== b.faction;
        return <line key={`${a.index}-${b.index}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y}
          stroke={enemy ? "#e06a5a" : colour(a.faction)} strokeOpacity={enemy ? 0.55 : 0.3} strokeWidth={enemy ? 1.6 : 1}
          strokeDasharray={enemy ? "3 2" : undefined} />;
      })}
      {castles.map((c) => {
        const p = pos(c);
        const r = 7 + 6 * Math.sqrt(c.commanders / maxCommanders);
        const moon = c.flags.some(isBloodMoon);
        const attacked = c.flags.some(isAttack);
        const other = c.flags.some((f) => !isBloodMoon(f) && !isAttack(f));
        return (
          <g key={c.index} onClick={() => onSelect(c.index)} className="cursor-pointer">
            <title>{`#${c.index} ${c.faction ?? "unclaimed"} · ${c.account ?? "no holder"} · ${c.commanders} commanders${c.flags.length ? ` · ${c.flags.join(", ")}` : ""}`}</title>
            {c.index === selected && <circle cx={p.x} cy={p.y} r={r + 5} fill="none" stroke="white" strokeWidth={1.5} />}
            {c.frontline && <circle cx={p.x} cy={p.y} r={r + 2.5} fill="none" stroke="#e06a5a" strokeOpacity={0.7} strokeWidth={1} />}
            {attacked && (
              <circle cx={p.x} cy={p.y} r={r + 3} fill="none" stroke="#ff4d3d" strokeWidth={2}>
                <animate attributeName="r" values={`${r + 2};${r + 8};${r + 2}`} dur="1.6s" repeatCount="indefinite" />
                <animate attributeName="stroke-opacity" values="0.9;0.1;0.9" dur="1.6s" repeatCount="indefinite" />
              </circle>
            )}
            <circle cx={p.x} cy={p.y} r={r} fill={colour(c.faction)} fillOpacity={0.35 + 0.65 * (c.relative_strength ?? 0)}
              stroke={colour(c.faction)} strokeWidth={1} />
            {castleIcon && <image href={castleIcon} x={p.x - r * 0.85} y={p.y - r * 0.85} width={r * 1.7} height={r * 1.7} pointerEvents="none" />}
            {moon && (moonIcon
              ? <image href={moonIcon} x={p.x + r - 5} y={p.y - r - 5} width={10} height={10} pointerEvents="none" />
              : <circle cx={p.x + r} cy={p.y - r} r={3} fill="#e0354a" />)}
            {other && <circle cx={p.x - r} cy={p.y - r} r={3} fill="#ffff77" />}
          </g>
        );
      })}
    </svg>
  );
}

function CastlePanel({ castle, war, onSelect, art }: { castle: CastleInfo; war: CastleWar; onSelect: (i: number) => void; art: Art }) {
  const [source, setSource] = useState("");
  const compare = useBuildMutation((s: string) => api.put("/compare", { source: s }));
  const area = castle.faction ? war.areas[castle.faction] : undefined;
  const pct = castle.relative_strength === null ? "–" : `${Math.round(castle.relative_strength * 100)}%`;
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (!source.trim()) return;
    compare.mutate(source.trim(), { onSuccess: () => { window.location.hash = "compare"; } });
  };
  const town = castle.faction ? art(`town-${castle.faction.toLowerCase()}.webp`) : undefined;
  return (
    <div className={town ? "grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)] 2xl:grid-cols-1" : ""}>
      {town && <img src={town} alt="" className="w-full self-start rounded-md object-cover 2xl:h-40 2xl:object-[center_30%]" />}
      <div className="min-w-0 space-y-3">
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
        <dt className="text-ink-400">Flags</dt><dd>{castle.flags.length ? castle.flags.map((f) => f.replace(/([a-z])([A-Z])/g, "$1 $2")).join(", ") : "–"}</dd>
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
  const art = useMemo(() => artFrom(w?.art), [w?.art]);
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
              <div key={name} className="panel bg-cover bg-center p-3" style={{ borderColor: colour(name),
                backgroundImage: art(`title-${name.toLowerCase()}.webp`) ? `linear-gradient(rgba(18,20,24,.78), rgba(18,20,24,.78)), url(${art(`title-${name.toLowerCase()}.webp`)})` : undefined }}>
                <p className="text-sm font-semibold" style={{ color: colour(name) }}>{name}</p>
                <p className="text-2xl text-ink-200">{f.castles} <span className="text-sm text-ink-400">castles</span></p>
                <p className="text-xs text-ink-400">{f.commanders} commanders · {f.frontline} on the front line</p>
              </div>
            ))}
          </div>
          <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="panel p-2">
              <WarMap castles={w.castles} selected={selected} onSelect={setSelected} art={art} />
              <p className="px-2 pb-1 text-xs text-ink-400">
                Shading: each faction's territory (nearest castle). Size: commanders. Brightness: relative strength.
                Red ring and dashed links: next to another faction. Pulsing ring: under attack. Red moon: blood moon. Yellow dot: other flags.
                Grid positions come from GGG's castles API; the game generates the real Atlas terrain, so this is a layout, not a picture of it.
              </p>
            </div>
            <div className="panel p-4">
              {castle ? <CastlePanel castle={castle} war={w} onSelect={setSelected} art={art} /> : (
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
