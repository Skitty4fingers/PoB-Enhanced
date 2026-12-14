import { Bookmark, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useBuildMutation } from "../api/hooks";
import { bookmarkUrl, profileCharacter, type PageCharacter } from "../api/ninja";
import type { BuildInfo, SourceInfo } from "../api/types";
import { workspace, workspaceUrl } from "../api/workspace";
import { useQuery } from "@tanstack/react-query";
import { ErrorText } from "./ErrorText";
import { Modal } from "./Modal";
import { ReplacesNote } from "./WorkspaceControls";

function BookmarkButton() {
  const name = workspace ?? "default";
  const bookmark = useRef<HTMLAnchorElement>(null);
  // React refuses javascript: links, and this one is meant to be dragged to the bookmarks bar.
  useEffect(() => bookmark.current?.setAttribute("href", bookmarkUrl(workspaceUrl(name))), [name]);
  return (
    <a ref={bookmark} className="btn btn-primary cursor-grab" title="Drag me to the bookmarks bar" onClick={(e) => e.preventDefault()}>
      <Bookmark size={14} /> Import to PoB ({name})
    </a>
  );
}

/** Set-up and use of the bookmark that sends a poe.ninja character page here. */
export function NinjaSteps({ link }: { link?: string }) {
  const character = profileCharacter(link);
  return (
    <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-ink-200">
      <li>
        Once: drag this to your bookmarks bar (Ctrl+Shift+B shows it).
        <div className="mt-1.5"><BookmarkButton /></div>
      </li>
      <li>
        {character
          ? <>Open <a className="text-gold-soft underline" href={link!.trim()} target="_blank" rel="noreferrer">{character} on poe.ninja <ExternalLink size={12} className="inline" /></a>.</>
          : "Open your character page on poe.ninja."}
      </li>
      <li>Press the bookmark there. You come back here with the character ready to import.</li>
    </ol>
  );
}

interface ImportResult {
  notes: string[];
  updated: boolean;
  questChoices: { var: string; title: string; options: string[] }[];
}

/** What an import left open: things to check, and quest rewards poe.ninja knows were earned but not which one was picked. */
function ImportDone({ name, result, onClose }: { name: string; result: ImportResult; onClose: () => void }) {
  const [picks, setPicks] = useState<Record<string, string>>({});
  const save = useBuildMutation(() => api.patch("/config", { values: picks }));
  const picked = Object.keys(picks).length > 0;
  return (
    <Modal title={`${name} ${result.updated ? "updated" : "imported"}`} onClose={onClose}>
      {result.questChoices.length > 0 && (
        <div className="mb-4">
          <p className="text-sm text-ink-200">Which quest rewards did you pick? The game doesn't tell poe.ninja. You can change them later in Config.</p>
          <div className="mt-3 space-y-3">
            {result.questChoices.map((q) => (
              <label key={q.var} className="block text-sm text-ink-400">
                {q.title}
                <select
                  className="input mt-1"
                  value={picks[q.var] ?? ""}
                  onChange={(e) => setPicks(({ [q.var]: _, ...rest }) => (e.target.value ? { ...rest, [q.var]: e.target.value } : rest))}
                >
                  <option value="">Not sure (leave it out)</option>
                  {q.options.map((o) => <option key={o} value={o}>{o.split(/\s*\n\s*/).join(", ")}</option>)}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}
      {result.notes.length > 0 && (
        <>
          <p className="text-sm text-ink-200">Worth checking:</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-400">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </>
      )}
      <ErrorText error={save.error} />
      <div className="mt-4 flex justify-end">
        <button className="btn btn-primary" autoFocus disabled={save.isPending} onClick={() => (picked ? save.mutate(undefined, { onSuccess: onClose }) : onClose())}>
          {picked ? "Save" : "Done"}
        </button>
      </div>
    </Modal>
  );
}

/** Asks before importing: any website could open this page with a build attached. */
export function NinjaImportDialog({ character, info, onClose }: { character: PageCharacter; info?: BuildInfo; onClose: () => void }) {
  const source = useQuery({ queryKey: ["build-source"], queryFn: () => api.get<SourceInfo>("/build/source") });
  const [done, setDone] = useState<ImportResult | null>(null);
  const m = useBuildMutation(() => api.post<ImportResult>("/build/import-page", character));
  const name = profileCharacter(character.link) ?? "this character";
  const update = source.data?.source === character.link;
  const run = () => m.mutate(undefined, { onSuccess: (r) => (r.notes.length || r.questChoices.length ? setDone(r) : onClose()) });
  if (done) return <ImportDone name={name} result={done} onClose={onClose} />;
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  const earned = character.quests?.filter((q) => q.status === "earned").length ?? 0;
  return (
    <Modal title={update ? `Update ${name}` : `Import ${name}`} onClose={onClose}>
      <p className="text-sm text-ink-200">
        From poe.ninja, with {count(character.skills.length, "skill")}, {count(character.weapons.length, "weapon")} and {count(earned, "quest reward")}.
      </p>
      {!character.quests && (
        <div className="mt-3 rounded border border-gold/40 p-3">
          <p className="text-sm text-ink-200">Your bookmark is an older one that doesn't read quest rewards, so this import leaves them out. Replace it with this one, then press it on your character page again:</p>
          <div className="mt-2"><BookmarkButton /></div>
        </div>
      )}
      {update
        ? <p className="mt-3 text-xs text-ink-400">Your Config tab settings are kept{character.quests?.length ? ", with quest rewards brought up to date" : ""}. Other changes you made here are replaced; Undo brings them back.</p>
        : <ReplacesNote info={info} />}
      <ErrorText error={m.error} />
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" autoFocus disabled={m.isPending} onClick={run}>{m.isPending ? "Importing…" : update ? "Update" : "Import"}</button>
      </div>
    </Modal>
  );
}
