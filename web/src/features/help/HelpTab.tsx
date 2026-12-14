import {
  ArrowLeftRight, ArrowRight, BookOpen, Bot, CircleHelp, ClipboardCheck, Gauge, Gem, HeartPulse, History, LifeBuoy, Network, Rocket, Search,
  TrendingUp,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Jump to another tab (App listens for hash changes). */
function go(tab: string) {
  window.location.hash = tab;
}

function Open({ tab, children }: { tab: string; children: ReactNode }) {
  return (
    <button className="btn mt-3" onClick={() => go(tab)}>
      {children} <ArrowRight size={14} />
    </button>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="mt-3 space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gold/15 text-xs font-semibold text-gold-soft">{i + 1}</span>
          <span className="pt-0.5">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function Points({ items }: { items: ReactNode[] }) {
  return (
    <ul className="mt-2 space-y-1.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink-400" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Term({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-ink-200">{children}</strong>;
}

function Kbd({ children }: { children: ReactNode }) {
  return <code className="rounded border border-ink-600 bg-ink-800 px-1 py-px text-xs text-ink-200">{children}</code>;
}

type Section = { id: string; title: string; icon: ReactNode; body: ReactNode };

const SECTIONS: Section[] = [
  {
    id: "start",
    title: "Quick start",
    icon: <Rocket size={15} />,
    body: (
      <>
        <p>PoB-Enhanced runs Path of Building&apos;s own calculator. Every number here is measured in <Term>your</Term> build, with your Config tab settings.</p>
        <Steps
          items={[
            <>The button next to the logo shows the <Term>character and workspace</Term> you&apos;re working on. Click it to switch, or to start a new workspace for another character.</>,
            <>Press <Term>Import</Term> (top right) and paste a PoB share code, a link (pobb.in, pastebin, Maxroll, poe2db, Rentry), or XML.</>,
            <>For a <Term>poe.ninja character</Term>, Import has a bookmark to drag to your bookmarks bar once. Press it on your character page and the character comes here with its gear, skills and weapons. <Term>Update</Term> takes you back to that page.</>,
            <>Check the <Term>summary card</Term> in the sidebar: DPS, EHP and your resources (Mana, Spirit, Rage, Runic Ward).</>,
            <>Set the <Term>Config</Term> tab to how you actually play (enemy conditions, buffs, charges). It changes every number.</>,
            <>Follow the <Term>Tree</Term> advisor for passive points, and use <Term>Upgrades</Term> before you spend currency.</>,
            <>When your character changes in game, press <Term>Update</Term> in the header to re-import it. Your Config settings are kept.</>,
          ]}
        />
        <p className="mt-3">Press <Kbd>Ctrl</Kbd>+<Kbd>K</Kbd> anywhere to search tabs, commands, passives, items, skills, config options and stats.</p>
      </>
    ),
  },
  {
    id: "summary",
    title: "The summary card",
    icon: <Gauge size={15} />,
    body: (
      <>
        <p>The card at the top of the sidebar recalculates after every change, whether you make it here or an AI agent makes it over MCP.</p>
        <Points
          items={[
            <><Term>DPS</Term>: the main skill&apos;s damage. For totem skills it counts every totem your Spirit can keep up (PoB itself shows one totem).</>,
            <><Term>EHP</Term>: effective hit pool, with Life and Energy Shield below it.</>,
            <><Term>Resources</Term>: only the ones your character has. <Term>net</Term> is regeneration minus what the main skill spends per second; red means it drains.</>,
            <><Term>Spirit</Term>: what is reserved and how much is free. A warning appears when Spirit limits your totems.</>,
            <>After a change, a green or red <Term>chip</Term> shows how much DPS or EHP moved. Hover DPS, EHP or Spirit for a breakdown (defences, resistances, reservations).</>,
          ]}
        />
      </>
    ),
  },
  {
    id: "health",
    title: "Build check",
    icon: <HeartPulse size={15} />,
    body: (
      <>
        <p>A list of what is wrong with the build, worst first, each with a fix and a button to the tab that has it. The summary card shows a one-line result; click it to open the list.</p>
        <Points
          items={[
            <>Uncapped or negative resistances, unspent passive and ascendancy points, a main skill with few supports.</>,
            <>Unmet attribute requirements, Spirit shortfalls or unused Spirit, a main skill that drains mana.</>,
            <>Empty gear, off-hand, flask, charm and jewel slots, low life for your level, no movement speed.</>,
          ]}
        />
        <Open tab="upgrades/health">Open Build check</Open>
      </>
    ),
  },
  {
    id: "history",
    title: "Undo, history and saved builds",
    icon: <History size={15} />,
    body: (
      <Points
        items={[
          <><Term>Undo</Term> and <Term>Redo</Term> are in the header (<Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd>, <Kbd>Ctrl</Kbd>+<Kbd>Y</Kbd>). They cover every change, including ones an AI agent makes.</>,
          <><Term>History</Term> lists the changes; go back to any point, or add a named checkpoint before experimenting.</>,
          <><Term>Builds</Term> saves named copies to the server's data folder. The current build is also kept automatically, so it comes back after a restart or update.</>,
        ]}
      />
    ),
  },
  {
    id: "tree",
    title: "Tree and advisor",
    icon: <Network size={15} />,
    body: (
      <>
        <p>The passive tree uses the game&apos;s own artwork. Hover a node for its stats and what allocating it would change.</p>
        <Points
          items={[
            <><Term>Next point</Term> (green, NEXT): the best node to take next, with the path to it.</>,
            <><Term>Move a point</Term> (red, MOVE): the allocated point that is cheapest to refund, and what it gains elsewhere.</>,
            <><Term>Attribute nodes</Term> (amber): which +5 Str/Dex/Int choices to switch. Gear and gem requirements are respected.</>,
            <>Choose <Term>Balanced</Term>, <Term>Damage</Term> or <Term>Defence</Term> to change what the advisor optimises for.</>,
            <>Taking an <Term>attribute passive</Term> asks which attribute you chose (or press <Kbd>S</Kbd>, <Kbd>D</Kbd> or <Kbd>I</Kbd>). Click one you have allocated to change or refund it.</>,
            <>Some passives hold several effects. Click one you have allocated to pick another; the passives that depend on the old pick are refunded.</>,
            <>Stats marked <Term>not counted</Term> are ones PoB can&apos;t read. No number includes them, so the advisor lists nearby passives like that under <Term>Can&apos;t be measured</Term>.</>,
            <>A build from before 1.0 keeps its old tree. Press <Term>Convert to 1.0</Term> at the top to move it; you see what was lost or changed and can undo it.</>,
            <>Import or copy official <Kbd>pathofexile2.com/game/passive-skill-tree</Kbd> links with the tree link buttons.</>,
          ]}
        />
        <Open tab="tree">Open Tree</Open>
      </>
    ),
  },
  {
    id: "upgrades",
    title: "Upgrades",
    icon: <TrendingUp size={15} />,
    body: (
      <>
        <p>Everything in Upgrades is measured in your build. Pick Balanced (DPS% + EHP%), Damage or Defence at the top.</p>
        <Points
          items={[
            <><Term>Check item</Term>: paste any item (Ctrl+C in game or from trade) for an upgrade / sidegrade / downgrade verdict. It checks every damage skill, totems, Spirit, attribute requirements and skills the swap would remove. Click a skill to see why its damage changes. <Term>Do this before buying anything.</Term></>,
            <><Term>Gear</Term>: what each item and mod is worth (dead mods flagged), what to look for on a replacement, and <Term>Search trade</Term>, which shows what is actually listed now, each listing measured in your build (seller details, copy whisper, a Buy now only filter). <Term>Design best rare</Term> builds the best rare for the slot from the real mod pool, measured in your build, with a trade search for it.</>,
            <><Term>Jewels</Term>: the same for jewels, plus the best unique jewels for each socket with the variant to buy (for example Prism of Belief rolled for your main skill).</>,
            <><Term>Sockets</Term>: what each rune, soul core and idol is worth and the best legal replacements. It respects corruption, level, per-item limits and character-wide limits (for example Ancient Augment). <Term>Build plan</Term> gives an ordered list of swaps measured together.</>,
            <><Term>Reforging</Term>: which modifiers of your rares to replace with a Forgemark, which material to use and what it costs, with the odds. <Term>Try</Term> puts an outcome on your item in the planner. You can also paste an item you don&apos;t wear.</>,
            <><Term>Gems</Term>: what each support is worth, the best swap for the weakest one, and level/quality upgrades. One click applies a suggestion.</>,
            <><Term>Shop</Term>: uniques that would help most, with poe.ninja prices and a budget filter. <Term>Best in shop</Term> searches real listings (rares too) and keeps only the upgrades.</>,
          ]}
        />
        <Open tab="upgrades">Open Upgrades</Open>
      </>
    ),
  },
  {
    id: "check",
    title: "Check before you buy",
    icon: <ClipboardCheck size={15} />,
    body: (
      <>
        <Steps
          items={[
            <>In game or on the trade site, hover the item and press <Kbd>Ctrl</Kbd>+<Kbd>C</Kbd>.</>,
            <>Open <Term>Upgrades → Check item</Term> (or the Items tab) and paste it.</>,
            <>Read the verdict and warnings: <Term>totems lost</Term>, <Term>Spirit short</Term>, <Term>attribute requirement</Term> or <Term>removed skills</Term> matter more than the headline percent.</>,
            <>Compare several listings the same way; equip the winner from the Items tab if you want to keep working with it.</>,
          ]}
        />
        <p className="mt-3 text-ink-400">Lines PoB can&apos;t model are flagged &quot;unmodelled&quot;. Their effect is not in the numbers, so weigh them yourself.</p>
      </>
    ),
  },
  {
    id: "build",
    title: "Skills, Items and Config",
    icon: <Gem size={15} />,
    body: (
      <Points
        items={[
          <><Term>Skills</Term>: add gem groups, pick the main skill (the one DPS is shown for) and enable or disable groups.</>,
          <><Term>Items</Term>: equip from item text, unequip, or search uniques. Equipping an item with warnings asks first.</>,
          <><Term>Config</Term>: enemy conditions, buffs, charges and custom modifiers. If a number looks wrong, check here first.</>,
        ]}
      />
    ),
  },
  {
    id: "guide",
    title: "Build guides",
    icon: <BookOpen size={15} />,
    body: (
      <>
        <p>Upload a guide&apos;s PoE2 BuildPlanner <Kbd>.build</Kbd> file (Maxroll and the in-game planner export these).</p>
        <Points
          items={[
            <>See missing and extra passives, skill and support gaps, and the guide&apos;s gear notes.</>,
            <>The guide&apos;s notables are ranked by gain per point, each with its path and one-click allocate.</>,
            <>The guide&apos;s untaken nodes are outlined on the tree. Pick a level stage to compare against.</>,
          ]}
        />
        <Open tab="reference">Open Guide</Open>
      </>
    ),
  },
  {
    id: "compare",
    title: "Compare with another build",
    icon: <ArrowLeftRight size={15} />,
    body: (
      <>
        <p>Paste any build (a top ladder character's poe.ninja page, a guide's PoB link, an older version of yours) on the <Term>Compare</Term> tab.</p>
        <Points
          items={[
            <>DPS, EHP and stats side by side, items per slot, skills and the supports only one of you uses, notables only one of you takes, and config differences.</>,
            <><Term>Check</Term> any of their items in your build, or <Term>Copy</Term> it, their tree or their config across (undoable). Comparing never changes your build.</>,
          ]}
        />
        <Open tab="compare">Open Compare</Open>
      </>
    ),
  },
  {
    id: "search",
    title: "Search (Ctrl+K)",
    icon: <Search size={15} />,
    body: (
      <p>Press <Kbd>Ctrl</Kbd>+<Kbd>K</Kbd> (or the Search button in the header) and type: jump to a tab or Upgrades section, run a command (import, export, undo, saved builds), find a passive and centre the tree on it, or look up an equipped item, a gem, a config option or a stat&apos;s value.</p>
    ),
  },
  {
    id: "ai",
    title: "AI agents (MCP)",
    icon: <Bot size={15} />,
    body: (
      <>
        <p>Connect Claude, ChatGPT (Codex), Gemini (Antigravity), Grok, Muse, or a self-hosted model (LM Studio, Open WebUI with Ollama, LibreChat) to the same live build. The UI updates as the agent works, and Undo reverses anything it changes. The <Term>AI / MCP</Term> tab has copy-ready settings for each; cloud chat apps need a public HTTPS tunnel.</p>
        <pre className="mt-2 overflow-x-auto rounded border border-ink-700 bg-ink-900 p-2 text-xs text-ink-200">claude mcp add --transport http pob2 {window.location.origin}/mcp</pre>
        <p className="mt-2 text-ink-400">Ask things like &quot;check this item before I buy it&quot;, &quot;what should my next 5 points be?&quot; or &quot;which runes should I swap?&quot;.</p>
        <Open tab="ai">Open AI / MCP</Open>
      </>
    ),
  },
  {
    id: "tips",
    title: "Tips and limits",
    icon: <LifeBuoy size={15} />,
    body: (
      <Points
        items={[
          <>There is <Term>one live build</Term> per workspace, shared by every browser tab and agent that opens it. It is saved to the server's data folder after every change and comes back after a restart (Docker: keep the <Kbd>/data</Kbd> volume).</>,
          <>There is <Term>no login</Term>. Anyone who can reach the server can change the build, so keep it on localhost, your home network or a tailnet.</>,
          <>Numbers follow PoB&apos;s calculator. Mods PoB doesn&apos;t support show as unmodelled, and the advisors treat them as worth 0.</>,
          <>Nothing is changed by advice, checks, plans or comparisons. Only Allocate, Apply, Equip, Copy and similar buttons change the build, and Undo reverses any of them.</>,
          <>Upstream Path of Building bugs that affect the numbers (for example slam builds losing Fist of War) are fixed by small patches the engine applies at start-up.</>,
          <>Use your browser&apos;s back button or the tabs to move around; the URL keeps the current tab (<Kbd>#upgrades</Kbd>, <Kbd>#help</Kbd>).</>,
        ]}
      />
    ),
  },
];

export function HelpTab() {
  const [active, setActive] = useState(SECTIONS[0].id);
  const container = useRef<HTMLDivElement>(null);
  // Highlight the section being read.
  useEffect(() => {
    const root = container.current?.closest(".overflow-y-auto") ?? null;
    const obs = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id.replace("help-", ""));
      },
      { root, rootMargin: "0px 0px -60% 0px" },
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(`help-${s.id}`);
      if (el) obs.observe(el);
    }
    return () => obs.disconnect();
  }, []);
  const jump = (id: string) => document.getElementById(`help-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div ref={container} className="mx-auto flex max-w-5xl gap-8 p-4 md:p-6">
      <nav className="sticky top-0 hidden w-48 shrink-0 self-start md:block" aria-label="Help sections">
        <div className="label mb-2 flex items-center gap-1.5"><CircleHelp size={13} /> Help</div>
        <ul className="space-y-0.5">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => jump(s.id)}
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition ${
                  active === s.id ? "bg-gold/10 text-gold-soft" : "text-ink-400 hover:text-ink-200"
                }`}
              >
                {s.icon} {s.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 flex-1 space-y-4 text-sm leading-6 text-ink-400">
        <header className="panel p-5">
          <h1 className="flex items-center gap-2 text-lg font-semibold text-gold-soft"><CircleHelp size={20} /> How to use PoB-Enhanced</h1>
          <p className="mt-1">A short guide to every part of the app. New here? Start with the quick start below.</p>
        </header>
        {SECTIONS.map((s) => (
          <section key={s.id} id={`help-${s.id}`} className="panel scroll-mt-4 p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink-200">
              <span className="text-gold-soft">{s.icon}</span> {s.title}
            </h2>
            <div className="mt-2">{s.body}</div>
          </section>
        ))}
        <p className="pb-6 text-center text-xs">
          More detail: <a className="text-gold-soft hover:underline" href="https://skitty4fingers.github.io/PoB-Enhanced/" target="_blank" rel="noreferrer">project site</a>
          {" · "}
          <a className="text-gold-soft hover:underline" href="/docs" target="_blank" rel="noreferrer">REST API reference</a>
        </p>
      </div>
    </div>
  );
}

/** One-time banner for first visits, pointing at the guide. */
export function WelcomeBanner() {
  const [show, setShow] = useState(() => {
    try {
      return localStorage.getItem("pob2.helpSeen") !== "1";
    } catch {
      return false;
    }
  });
  if (!show) return null;
  const dismiss = () => {
    try {
      localStorage.setItem("pob2.helpSeen", "1");
    } catch {
      /* private mode: just hide it */
    }
    setShow(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-gold/30 bg-gold/10 px-4 py-2 text-sm text-ink-200">
      <CircleHelp size={15} className="hidden text-gold-soft sm:block" />
      <span className="min-w-0 flex-1">New to PoB-Enhanced? The help guide walks through importing your character and every tool.</span>
      <button className="btn btn-primary" onClick={() => { dismiss(); go("help"); }}>Open the guide</button>
      <button className="btn btn-ghost text-ink-400" onClick={dismiss}>Dismiss</button>
    </div>
  );
}

