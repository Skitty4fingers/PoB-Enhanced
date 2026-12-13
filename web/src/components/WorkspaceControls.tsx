import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, FilePlus2, FolderOpen, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import { useBuildMutation } from "../api/hooks";
import type { BuildInfo, SavedBuild, WorkspaceSummary } from "../api/types";
import {
  forgetWorkspace, isWorkspaceName, mcpUrl, normalizeWorkspace, openWorkspace, randomWorkspace, recentWorkspaces, workspace, workspaceUrl,
} from "../api/workspace";
import { ClassPortrait } from "./ClassPortrait";
import { ErrorText } from "./ErrorText";
import { ago } from "./format";
import { Modal } from "./Modal";

const GENERIC_NAMES = new Set(["New Build", "Imported Build", "Unnamed build"]);

type Character = { className?: string; ascendClassName?: string; level?: number };

/** "Stormweaver, level 90" */
const describe = (c: Character) => [c.ascendClassName ?? c.className, c.level ? `level ${c.level}` : null].filter(Boolean).join(", ");

/** A build's own name, unless it is one PoB gives every build. */
const ownName = (name?: string) => (name && !GENERIC_NAMES.has(name) ? name : undefined);

/** Name field for a workspace that isn't in the list yet. */
function WorkspaceForm({ suggestion, submit }: { suggestion: string; submit: string }) {
  const [name, setName] = useState(suggestion);
  const clean = normalizeWorkspace(name);
  const ok = isWorkspaceName(clean);
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (ok) openWorkspace(clean);
  };
  return (
    <form onSubmit={go}>
      <label className="block">
        <span className="label">New workspace, or the name of one you were given</span>
        <span className="mt-1 flex gap-2">
          <input className="input min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. your name or character" />
          <button className="btn btn-primary shrink-0" disabled={!ok}><FilePlus2 size={14} /> {submit}</button>
        </span>
      </label>
      <p className="mt-1 text-xs text-ink-400">
        {name && !ok ? "Use letters, digits and dashes, up to 32. " : ""}
        Anyone with a workspace's link can see and edit its build.
      </p>
    </form>
  );
}

/** Workspaces opened in this browser, with the character in each. */
function WorkspaceList({ names, onForget }: { names: string[]; onForget: (name: string) => void }) {
  const summaries = useQuery({
    queryKey: ["workspaces", names.join()],
    queryFn: () => api.post<WorkspaceSummary[]>("/workspaces/summary", { names }),
    enabled: names.length > 0,
  });
  return (
    <ul className="space-y-1">
      {names.map((name) => {
        const s = summaries.data?.find((x) => x.name === name);
        const title = s?.className ? describe(s) : summaries.isLoading ? "…" : "Empty";
        return (
          <li key={name} className="flex items-center gap-1">
            <button type="button" onClick={() => openWorkspace(name)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded border border-ink-700 px-3 py-2 text-left hover:border-gold hover:bg-ink-800">
              <ClassPortrait name={s?.ascendClassName ?? s?.className} version={s?.latestTreeVersion} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink-200">{title}{ownName(s?.buildName) ? <span className="text-ink-400"> · {s?.buildName}</span> : null}</span>
                <span className="block truncate text-xs text-ink-400">Workspace {name}{s?.savedAt ? ` · last used ${ago(s.savedAt)}` : ""}</span>
              </span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onForget(name)} aria-label={`Remove ${name} from this list`}
              title="Remove from this list. The workspace and its builds stay on the server.">
              <X size={14} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Shown at "/" when this browser has never opened a workspace. */
export function WorkspaceGate() {
  return (
    <div className="flex h-full items-start justify-center bg-ink-950 p-4 pt-[15vh]">
      <div className="panel w-full max-w-md p-5">
        <div className="mb-3 flex items-center gap-2">
          <div className="h-6 w-6 rounded-full border-[5px] border-gold bg-ink-950" />
          <span className="font-semibold tracking-wide text-gold-soft">PoB2 Enhanced</span>
        </div>
        <p className="mb-4 text-sm text-ink-400">
          A workspace holds one character you're working on, with its undo history and saved builds. Pick a name to start one, or enter
          an existing name to open it. There's no login: share the link with anyone you want to plan with.
        </p>
        <WorkspaceForm suggestion={randomWorkspace()} submit="Open" />
      </div>
    </div>
  );
}

function CopyField({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* no clipboard over plain http: the field is selectable */
    }
  };
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="mt-1 flex gap-1">
        <input readOnly className="input font-mono text-xs" value={text} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-ghost" onClick={copy} aria-label={`Copy ${label}`}>
          {copied ? <Check size={14} className="text-good" /> : <Copy size={14} />}
        </button>
      </div>
    </label>
  );
}

/** Characters saved in this workspace; opening one replaces the one being worked on. */
function SavedCharacters({ onOpened }: { onOpened: () => void }) {
  const builds = useQuery({ queryKey: ["saved-builds"], queryFn: () => api.get<SavedBuild[]>("/builds") });
  const open = useBuildMutation((id: string) => api.post(`/builds/${encodeURIComponent(id)}/open`));
  if (!builds.data?.length) return null;
  return (
    <section>
      <h3 className="label mb-1.5">Saved builds in this workspace</h3>
      <ul className="space-y-1">
        {builds.data.slice(0, 6).map((b) => (
          <li key={b.id}>
            <button type="button" disabled={open.isPending} onClick={() => open.mutate(b.id, { onSuccess: onOpened })}
              className="flex w-full items-center gap-3 rounded border border-ink-700 px-3 py-2 text-left hover:border-gold hover:bg-ink-800">
              <FolderOpen size={16} className="shrink-0 text-ink-400" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink-200">{b.name}</span>
                <span className="block truncate text-xs text-ink-400">{describe(b)} · saved {ago(b.savedAt)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-ink-400">Opening one replaces the character above. Undo brings it back.</p>
      <ErrorText error={open.error} />
    </section>
  );
}

/** Header button naming the character and workspace you're in; opens the switcher. */
export function WorkspaceSwitcher({ info }: { info?: BuildInfo }) {
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const character = info ? describe(info) : "Loading…";
  const show = () => {
    setNames(recentWorkspaces().filter((n) => n !== workspace));
    setOpen(true);
  };
  useEffect(() => {
    document.title = info ? `${describe(info)} · ${workspace ?? "default"} · PoB2 Enhanced` : "PoB2 Enhanced";
  }, [info]);
  useEffect(() => {
    const onCommand = (e: Event) => { if ((e as CustomEvent<string>).detail === "workspace") show(); };
    window.addEventListener("pob:command", onCommand);
    return () => window.removeEventListener("pob:command", onCommand);
  }, []);
  if (!workspace) return null;
  const portrait = { name: info?.ascendClassName ?? info?.className, version: info?.latestTreeVersion };
  return (
    <>
      <button onClick={show} aria-haspopup="dialog" title="Switch character or workspace"
        className="flex min-w-0 items-center gap-2.5 rounded border border-ink-600 bg-ink-800 py-1 pl-1.5 pr-2.5 text-left hover:border-gold">
        <ClassPortrait {...portrait} size={32} />
        <span className="min-w-0">
          <span className="block max-w-64 truncate text-sm font-semibold leading-tight text-gold-soft">{character}</span>
          <span className="block max-w-64 truncate text-xs leading-tight text-ink-400">
            Workspace <span className="text-ink-200">{workspace}</span>{ownName(info?.name) ? ` · ${info?.name}` : ""}
          </span>
        </span>
        <ChevronDown size={16} className="shrink-0 text-ink-400" />
      </button>
      {open && (
        <Modal title="Characters and workspaces" onClose={() => setOpen(false)}>
          <div className="max-h-[70vh] space-y-5 overflow-y-auto text-sm">
            <section>
              <h3 className="label mb-1.5">You're working on</h3>
              <div className="flex items-center gap-3 rounded border border-gold bg-ink-800 px-3 py-2">
                <ClassPortrait {...portrait} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-gold-soft">{character}{ownName(info?.name) ? <span className="font-normal text-ink-400"> · {info?.name}</span> : null}</div>
                  <div className="truncate text-xs text-ink-400">Workspace {workspace}</div>
                </div>
                <Check size={16} className="shrink-0 text-good" aria-label="Current" />
              </div>
            </section>
            {names.length > 0 && (
              <section>
                <h3 className="label mb-1.5">Switch to</h3>
                <WorkspaceList names={names} onForget={(n) => { forgetWorkspace(n); setNames((list) => list.filter((x) => x !== n)); }} />
              </section>
            )}
            <SavedCharacters onOpened={() => setOpen(false)} />
            <WorkspaceForm suggestion="" submit="Open" />
            <details>
              <summary className="cursor-pointer text-ink-200">Share this workspace</summary>
              <div className="mt-3 space-y-3">
                <CopyField label="Link (anyone with it can edit this build)" text={workspaceUrl(workspace)} />
                <CopyField label="MCP endpoint for AI agents" text={mcpUrl(workspace)} />
              </div>
            </details>
          </div>
        </Modal>
      )}
    </>
  );
}

/** For dialogs that replace the build: says whose. */
export function ReplacesNote({ info }: { info?: BuildInfo }) {
  return (
    <p className="mt-3 text-xs text-ink-400">
      This replaces {info ? <span className="text-ink-200">{describe(info)}</span> : "the current build"} in workspace{" "}
      <span className="text-ink-200">{workspace ?? "default"}</span>. To keep both, switch to another workspace first. Undo also brings it back.
    </p>
  );
}
