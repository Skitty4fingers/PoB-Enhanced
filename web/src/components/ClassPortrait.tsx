import { useQuery } from "@tanstack/react-query";
import { UserRound } from "lucide-react";

interface ArtManifest {
  atlases: Record<string, { kind: string }>;
  names: Record<string, [string, number][]>;
}

/** Artwork manifest of a tree version, or null when scripts/build_tree_art.py has not been run. */
export function useArtManifest(version?: string, enabled = true) {
  return useQuery({
    queryKey: ["static", "tree-art-manifest", version],
    queryFn: async () => {
      const res = await fetch(`/tree-art/${version}/manifest.json`);
      return res.ok ? ((await res.json()) as ArtManifest) : null;
    },
    enabled: enabled && !!version,
    staleTime: Infinity,
    retry: false,
  });
}

/** Image of a class or ascendancy from the tree artwork. */
export function classArtUrl(manifest: ArtManifest | null | undefined, version: string | undefined, name?: string) {
  const entry = manifest && name ? manifest.names[`Classes${name}`]?.[0] : undefined;
  if (!entry || manifest?.atlases[entry[0]]?.kind !== "files") return undefined;
  return `/tree-art/${version}/${entry[0]}/${entry[1]}.webp`;
}

export function ClassPortrait({ name, version, size = 36 }: { name?: string; version?: string; size?: number }) {
  const manifest = useArtManifest(version);
  const url = classArtUrl(manifest.data, version, name);
  return (
    <span aria-hidden className="grid shrink-0 place-items-center overflow-hidden rounded-full border border-ink-600 bg-ink-950" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <UserRound size={size * 0.55} className="text-ink-400" />}
    </span>
  );
}
