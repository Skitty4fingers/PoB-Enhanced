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

/** Set-up and use of the bookmark that sends a poe.ninja character page here. */
export function NinjaSteps({ link }: { link?: string }) {
  const name = workspace ?? "default";
  const bookmark = useRef<HTMLAnchorElement>(null);
  // React refuses javascript: links, and this one is meant to be dragged to the bookmarks bar.
  useEffect(() => bookmark.current?.setAttribute("href", bookmarkUrl(workspaceUrl(name))), [name]);
  const character = profileCharacter(link);
  return (
    <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-ink-200">
      <li>
        Once: drag this to your bookmarks bar (Ctrl+Shift+B shows it).
        <div className="mt-1.5">
          <a ref={bookmark} className="btn btn-primary cursor-grab" title="Drag me to the bookmarks bar" onClick={(e) => e.preventDefault()}>
            <Bookmark size={14} /> Import to PoB ({name})
          </a>
        </div>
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

/** Asks before importing: any website could open this page with a build attached. */
export function NinjaImportDialog({ character, info, onClose }: { character: PageCharacter; info?: BuildInfo; onClose: () => void }) {
  const source = useQuery({ queryKey: ["build-source"], queryFn: () => api.get<SourceInfo>("/build/source") });
  const [done, setDone] = useState<{ notes: string[]; updated: boolean } | null>(null);
  const m = useBuildMutation(() => api.post<{ notes: string[]; updated: boolean }>("/build/import-page", character));
  const name = profileCharacter(character.link) ?? "this character";
  const update = source.data?.source === character.link;
  const run = () => m.mutate(undefined, { onSuccess: (r) => (r.notes.length ? setDone(r) : onClose()) });
  if (done) {
    return (
      <Modal title={`${name} ${done.updated ? "updated" : "imported"}`} onClose={onClose}>
        <p className="text-sm text-ink-200">Worth checking:</p>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-400">{done.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        <div className="mt-4 flex justify-end"><button className="btn btn-primary" autoFocus onClick={onClose}>Done</button></div>
      </Modal>
    );
  }
  return (
    <Modal title={update ? `Update ${name}` : `Import ${name}`} onClose={onClose}>
      <p className="text-sm text-ink-200">
        From poe.ninja, with {character.skills.length} skill{character.skills.length === 1 ? "" : "s"} and {character.weapons.length} weapon{character.weapons.length === 1 ? "" : "s"}.
      </p>
      {update
        ? <p className="mt-3 text-xs text-ink-400">Your Config tab settings are kept. Other changes you made here are replaced; Undo brings them back.</p>
        : <ReplacesNote info={info} />}
      <ErrorText error={m.error} />
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" autoFocus disabled={m.isPending} onClick={run}>{m.isPending ? "Importing…" : update ? "Update" : "Import"}</button>
      </div>
    </Modal>
  );
}
