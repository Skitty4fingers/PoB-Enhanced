export interface BuildInfo {
  name?: string;
  className: string;
  ascendClassName?: string;
  level: number;
  levelAutoMode: boolean;
  treeVersion: string;
  latestTreeVersion?: string;
  pointsUsed: number;
  ascendancyPointsUsed: number;
  points: PointsStatus;
  mainSocketGroup?: number;
  mainSkill?: string;
}

/** What a workspace holds, read without starting it. Only `name` when it has no build yet. */
export interface WorkspaceSummary {
  name: string;
  className?: string;
  ascendClassName?: string;
  level?: number;
  buildName?: string;
  savedAt?: number;
  latestTreeVersion?: string;
}

export type SavedBuild = {
  id: string;
  name: string;
  className?: string;
  ascendClassName?: string;
  level?: number;
  mainSkill?: string;
  savedAt: number;
};

export interface StatRow {
  stat: string;
  label: string;
  value: number;
  formatted: string;
  overCap?: number;
  lowerIsBetter?: boolean;
  warning?: string;
}

export interface StatSummary {
  player: StatRow[];
  minion?: StatRow[];
  skillDPS: { name: string; dps: number; count: number; source?: string }[];
}

export interface Gem {
  name: string;
  level: number;
  quality: number;
  enabled: boolean;
  support: boolean;
  recognised: boolean;
}

export interface SkillGroup {
  index: number;
  label?: string;
  displayLabel?: string;
  slot?: string;
  enabled: boolean;
  isMain: boolean;
  gems: Gem[];
  activeSkills: { index: number; name: string; isMain: boolean }[];
  warnings?: string[];
}

export interface ModLine {
  text: string;
  kind: "enchant" | "rune" | "implicit" | "explicit";
  supported: boolean;
  crafted?: boolean;
}

export interface Item {
  id: number;
  name: string;
  title?: string;
  baseName: string;
  type: string;
  rarity: "NORMAL" | "MAGIC" | "RARE" | "UNIQUE" | "RELIC";
  corrupted?: boolean;
  itemLevel?: number;
  quality?: number;
  mods?: ModLine[];
  text?: string;
}

export interface SlotItem {
  slot: string;
  label?: string;
  jewelNodeId?: number;
  item?: Item;
}

export interface Overview {
  info: BuildInfo;
  stats: StatSummary;
  skills: SkillGroup[];
  items: { slot: string; name: string; rarity: string }[];
  config: Record<string, unknown>;
  revision: number;
}

export interface StatChange {
  stat: string;
  label: string;
  before: number;
  after: number;
  delta: number;
  percent?: number;
  better: boolean;
}

export interface Comparison {
  changes: StatChange[];
  pointDelta?: number;
  slot?: string;
  item?: string;
  budget?: BudgetCompare;
  /** Passives in the change whose stats PoB can't read, so the numbers leave them out. */
  unread?: UnreadNode[];
}

/** Spirit and totems for one calculation (PoB reports totem DPS per totem; these count real totems). */
export interface BudgetSummary {
  spirit: number;
  reserved: number;
  unreserved: number;
  totemCap?: number;
  totems?: number;
  totemsAffordable?: number;
  totemCost?: number;
  spiritLimited?: boolean;
  spiritShort?: number;
  perTotemDps?: number;
}

export interface BudgetCompare {
  before: BudgetSummary;
  after: BudgetSummary;
  effectiveBefore: number;
  effectiveAfter: number;
  warnings: string[];
}

export interface CompareSide {
  name?: string;
  className?: string;
  ascendClassName?: string;
  level?: number;
  mainSkill?: string;
  skill?: string;
  totems?: number;
  treeUrl?: string;
}

export interface CompareResult {
  source?: string | null;
  mine: CompareSide;
  theirs: CompareSide;
  stats: { key: string; label: string; mine: number; theirs: number; pct: number | null; theirsBetter: boolean | null }[];
  items: { slot: string; mine?: string | null; theirs?: string | null; theirsText?: string | null; same: boolean }[];
  skills: {
    skill: string;
    inMine: boolean;
    inTheirs: boolean;
    mainInMine: boolean;
    mainInTheirs: boolean;
    supportsOnlyTheirs: string[];
    supportsOnlyMine: string[];
  }[];
  tree: { mineNodes: number; theirsNodes: number; shared: number; notablesOnlyTheirs: string[]; notablesOnlyMine: string[] };
  config: { var: string; label: string; mine: unknown; theirs: unknown }[];
}

export interface DesignedRare {
  slot: string;
  base: string;
  itemLevel: number;
  replaces: string;
  text: string;
  mods: { type: "Prefix" | "Suffix"; affix?: string; family: string; tier: number; lines: string[]; gain: number }[];
  gain: { score: number; dpsPercent: number; ehpPercent: number };
  openAffixes: { prefixes: number; suffixes: number };
  tradeUrl?: string;
  tradeQuery?: Record<string, unknown>;
  note: string;
}

export interface JewelPlanStep {
  slot: string;
  name: string;
  variant?: string;
  replaces?: string;
  dpsPercent: number;
  ehpPercent: number;
  lifeDelta?: number;
  esDelta?: number;
  totemsDelta?: number;
  spiritDelta?: number;
  score: number;
  price?: string;
  priceDivine?: number;
  tradeUrl?: string;
}

export interface JewelSockets {
  metric: string;
  league?: string;
  sockets: { slot: string; nodeId: number; current?: string; suggestions: UniqueSuggestion[] }[];
  /** Sockets an item creates (Cadigan's Epiphany): rare or magic jewels only. */
  itemSockets?: { slot: string; parent: string; current?: string; currentRarity?: string; rule: string }[];
  /** Limited-to-1 uniques already worn, by name -> socket. */
  worn?: Record<string, string>;
  /** Jewels picked one after another, re-measured after each. */
  plan?: { steps: JewelPlanStep[]; total?: Gain };
  note?: string;
}

export interface Finding {
  severity: "high" | "medium" | "low";
  area: string;
  message: string;
  fix: string;
  tab?: string;
}

export interface BuildCheck {
  findings: Finding[];
  counts: { high: number; medium: number; low: number };
  level: number;
}

export interface Resource {
  key: string;
  label: string;
  total: number;
  unreserved?: number;
  regen?: number;
  costPerSecond?: number;
}

export interface Budget extends BudgetSummary {
  effectiveDps: number;
  free: number;
  ancestralBond?: boolean;
  reservations: { name: string; spirit: number; totem?: boolean; count?: number }[];
  skill?: string;
  ehp: number;
  life: number;
  es: number;
  resources: Resource[];
  defence: {
    armour: number;
    evasion: number;
    block: number;
    lifeRegen: number;
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
    maxHit: number;
  };
}

export interface ItemCheck {
  item: string;
  slot: string;
  replaces?: string;
  verdict: "upgrade" | "sidegrade" | "downgrade";
  /** Main skill DPS (all totems) and effective HP, as the verdict counts them. */
  dpsPercent: number;
  ehpPercent: number;
  /** Rings only: the result for every ring slot, the slot the ring does best in, and which ring to replace, if any. */
  slots?: ItemCheck[];
  recommended?: string;
  advice?: string;
  reasons: string[];
  warnings: string[];
  budget: { before: BudgetSummary; after: BudgetSummary };
  lostSkills: string[];
  /** The item needs a higher level than the character has. */
  levelShort?: { need: number; have: number };
  skills: { group: number; name: string; isMain?: boolean; before: number; after: number; percent?: number; totemsBefore?: number; totemsAfter?: number; lost?: boolean }[];
  defence: Record<string, { before: number; after: number }>;
  caveat: string;
  /** The item text that was checked (the REST check echoes it so a skill row can ask "why?"). */
  itemText?: string;
}

export interface ItemExplainLine {
  text: string;
  kind: string;
  /** Share of the skill's damage this line provides (what removing just it would cost). */
  percent: number;
}

export interface ItemExplain {
  skill: string;
  group: number;
  slot: string;
  replaces?: string;
  item: string;
  before: number;
  after: number;
  percent?: number;
  totemsBefore?: number;
  totemsAfter?: number;
  lost: ItemExplainLine[];
  gained: ItemExplainLine[];
  /** The rebuilt item didn't reproduce the real one exactly, so the line shares are approximate. */
  approximate?: boolean;
  moved: { key: string; label: string; before: number; after: number; percent: number; pct?: boolean }[];
}

/** A passive with stat lines PoB can't read. */
export interface UnreadNode {
  id: number;
  name: string;
  lines: string[];
}

export interface ConvertedPassive {
  id: number;
  name?: string;
  type: string;
  ascendancy?: string;
  newName?: string;
  before?: string;
  after?: string;
}

/** What moving a build to the newest passive tree changed. */
export interface TreeConversion {
  from: string;
  to: string;
  kept: number;
  removed: ConvertedPassive[];
  unlinked: ConvertedPassive[];
  changed: ConvertedPassive[];
  jewels: string[];
  classChanged?: string;
}

export interface TreeNodeInfo {
  id: number;
  name: string;
  type: string;
  ascendancy?: string;
  allocated: boolean;
  stats?: string[];
  pathLength?: number;
  choices?: PassiveChoice[];
  /** Stat lines PoB can't read. */
  unread?: string[];
}

/** One effect of a "choice" passive (Bannerlord, Infernal Covenant...): the node has exactly one picked. */
export interface PassiveChoice {
  id: number;
  name: string;
  stats: string[];
  icon?: string;
  selected?: boolean;
}

export interface LayoutNode {
  id: number;
  x: number;
  y: number;
  type: string;
  name?: string;
  ascendancy?: string;
  /** Artwork asset names (see /tree-art/<version>/manifest.json) and draw radii in tree units. */
  icon?: string;
  r?: number;
  frame?: [string, string, string]; // unallocated, can-allocate, allocated
  fr?: number;
  effect?: string;
  er?: number;
  options?: { name: string; icon: string }[];
  /** Class-dependent passive: its version per class or ascendancy (the server already applies the build's). */
  classOptions?: Record<string, { name?: string; icon?: string }>;
  choices?: PassiveChoice[];
  unread?: string[];
  /** Only on the tree while `node` has this effect picked (no `effect`: a placeholder shown before any pick). */
  requires?: { node: number; name?: string; effect?: number; choice?: string };
}

/** [from, to] for a straight connection, or [from, to, cx, cy, r] for one following an orbit arc. */
export type LayoutEdge = [number, number] | [number, number, number, number, number];

export interface LayoutImage {
  x: number;
  y: number;
  image: string;
  r?: number;
}

export interface LayoutClass {
  id: number;
  name: string;
  startNode?: number;
  image: string;
  ascendancyImages: Record<string, string>;
  x: number;
  y: number;
  w: number;
  h: number;
  treeW?: number;
  activeW?: number;
}

export interface LayoutAscendancy {
  name: string;
  className: string;
  image: string;
  x: number;
  y: number;
  w: number;
  h: number;
  replace?: boolean;
  replaceBy?: string;
}

export interface TreeLayout {
  treeVersion: string;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  decorations?: LayoutImage[];
  classes?: LayoutClass[];
  ascendancies?: LayoutAscendancy[];
  allocated: number[];
  /** Picked effect id of each allocated choice passive. */
  choices?: Record<string, number>;
  attributes?: Record<string, string>;
  jewels?: Record<string, SocketedJewel>;
  className?: string;
  ascendClassName?: string;
}

export interface ConfigOption {
  var: string;
  type: "check" | "count" | "integer" | "float" | "list";
  label: string;
  section?: string;
  value: unknown;
  default: unknown;
  shown: boolean;
  choices?: { value: string | number; label: string }[];
}

export interface ClassInfo {
  id: number;
  name: string;
  ascendancies: string[];
}

// -- reference build (PoE2 BuildPlanner .build guide) --------------------------------------------------

export interface ReferenceSummary {
  name?: string;
  author?: string;
  link?: string;
  ascendancy?: string;
  passives: number;
  skills: number;
  items: number;
}

export interface RefNode {
  id: number;
  name?: string;
  type: string;
  ascendancy?: string;
}

export interface ReferenceSkill {
  name: string;
  note?: string;
  found: boolean;
  group?: number;
  enabled?: boolean;
  supports: string[];
  missingSupports: string[];
  extraSupports: string[];
  tierDifferences: { reference: string; current: string }[];
}

export interface ReferenceItem {
  slot: string;
  uniqueName?: string;
  note?: string;
  equipped?: { name: string; title?: string; baseName?: string; rarity?: string };
  match?: boolean;
}

export interface ReferenceCompare {
  name?: string;
  author?: string;
  link?: string;
  description?: string;
  level: number;
  stages: { from: number; to: number }[];
  ascendancy?: { internalId: string; className: string; name: string };
  current: { className?: string; ascendClassName?: string; points: number; ascendancyPoints: number };
  passives: {
    referencePoints: number;
    referenceAscendancyPoints: number;
    matched: number;
    missing: RefNode[];
    extra: RefNode[];
    weaponSetMismatch: number;
    unknown: string[];
    /** Guide passives nothing links to the start: the file leaves out a passive in between. */
    disconnected: RefNode[];
    /** Choice passives whose effect the file doesn't say. */
    undecided: { id: number; name: string; options: string[] }[];
  };
  skills: ReferenceSkill[];
  items: ReferenceItem[];
  unknownGems: string[];
}

export interface ImpactSummary {
  points: number;
  dpsPercent: number;
  ehpPercent: number;
  lifeDelta: number;
  esDelta: number;
}

export interface ImpactStep extends ImpactSummary {
  id: number;
  name: string;
  type: string;
  ascendancy?: string;
  path?: number[];
  score?: number;
  /** Set when the guide takes this node with weapon set points (1 or 2). */
  weaponSet?: number;
  unread?: UnreadNode[];
}

export interface ReferenceImpact {
  level: number;
  base: { dps: number; ehp: number; life: number; es: number };
  fullTree: ImpactSummary & { added: number; removed: number; changes: StatChange[] };
  steps: ImpactStep[];
  extras: ImpactStep[];
}

// -- advisor ---------------------------------------------------------------------------------------------

/** Passive and ascendancy points: spent, what the character has (`known`: from an import or the user, else PoB's
 * estimate from the level) and what is free. Ascendancy points are never guessed: unknown means all spent. */
export interface PointsStatus {
  level: number;
  passive: { used: number; available: number; free: number; known: boolean; estimated?: boolean };
  ascendancy: { used: number; available: number; free: number; known: boolean };
}

export interface AdviceStep extends ImpactSummary {
  score: number;
  perPoint: number;
  target: RefNode;
  first: RefNode;
  /** Allocation order: path[0] touches your tree, the last id is the target. */
  path: number[];
  reason?: string;
  inGuide: boolean;
  /** Set when the step spends weapon set points (1 or 2) rather than normal points. */
  weaponSet?: number;
  unread?: UnreadNode[];
}

export interface AdviceRefund extends ImpactSummary {
  score: number;
  node: RefNode;
  reason: string;
  notInGuide: boolean;
  unread?: UnreadNode[];
}

/** The +5 attribute nodes an allocation would take, and what can be picked on them. */
export interface AttributePath {
  nodes: number[];
  options: { name: string; value?: number; required?: number }[];
  /** The pick of the one allocated attribute node asked about. */
  current?: string;
}

export interface AttributeAdvice {
  id: number;
  current: string;
  recommended: string;
  weaponSet: number;
  reason: string;
  dpsPercent?: number;
  ehpPercent?: number;
  lifeDelta?: number;
  esDelta?: number;
  blockedBy?: string;
}

export interface Advice {
  mode: "guide" | "free";
  guide?: { name?: string; level: number };
  metric: "balanced" | "dps" | "ehp";
  next?: AdviceStep;
  steps: AdviceStep[];
  refunds: AdviceRefund[];
  /** Nearby notables PoB can't (fully) measure, closest first. */
  unmeasured: { target: RefNode; points: number; path: number[]; weaponSet?: number; lines: string[]; dpsPercent: number; ehpPercent: number }[];
  move?: { refund: AdviceRefund; allocate: AdviceStep; netPerPoint: number; reason: string };
  points?: PointsStatus;
  attributes: { totals: Record<string, { value: number; required: number }>; nodes: AttributeAdvice[]; changes: number };
}

export interface SocketedJewel {
  name: string;
  title?: string;
  baseName?: string;
  rarity?: string;
  mods?: ModLine[];
}

// -- gear, shopping and gems advisors ---------------------------------------------------------------------

export interface Gain {
  dpsPercent: number;
  ehpPercent: number;
  lifeDelta: number;
  esDelta: number;
  score: number;
  /** Totems you could keep up, and Spirit, compared with now (only present when they change). */
  totemsDelta?: number;
  spiritDelta?: number;
}

export interface GearMod extends Gain {
  text: string;
  kind: "implicit" | "explicit";
  dead?: boolean;
  unmeasured?: boolean;
  requirement?: string;
}

export interface GearSlotRef {
  slot: string;
  jewel?: boolean;
  itemSocket?: boolean;
  nodeId?: number;
  item?: { name: string; rarity: string; baseName: string };
}

export interface GearSlot {
  slot: string;
  metric: string;
  jewel?: boolean;
  itemSocket?: boolean;
  item?: { name: string; rarity: string; baseName: string; title?: string };
  modsWorth?: Gain;
  /** What the build loses with the slot empty. */
  itemWorth?: Gain;
  mods?: GearMod[];
  deadMods?: number;
  lookFor?: { id: string; text: string; value: number; percent: number }[];
  currentPercent?: number;
  idealPercent?: number;
  headroom?: number;
  tradeUrl?: string;
  league?: string;
  unsupported?: boolean;
  testBase?: string;
}

export interface ReforgeOutcome {
  id: string;
  type: string;
  lines: string[];
  gain: number;
  tierLevel: number;
}

/** One modifier of a rare: what it is worth, and what a Forgemark would give on average instead. */
export interface ReforgeMod {
  indexes: number[];
  lines: string[];
  type?: "Prefix" | "Suffix";
  tierLevel?: number;
  worth?: number;
  requirement?: string;
  note?: string;
  marked?: boolean;
  /** Best-value material for this modifier. */
  best?: string;
  options?: { material: string; mark: string; average: number; better: number; outcomes: number; worst: number; best: ReforgeOutcome[] }[];
  upgrade?: { material: string; id: string; lines: string[]; gain: number };
}

export interface ReforgePick { row: number; lines: string[]; type: string; material: string; mark: string; average: number; better: number; worst: number; worth: number; best: ReforgeOutcome[] }

export interface ReforgeAdvice {
  slot: string;
  item: { name: string; rarity: string; baseName: string };
  blocked?: string;
  itemLevel?: number;
  itemLevelAssumed?: boolean;
  mods?: ReforgeMod[];
  /** The one modifier to mark (a reforge changes one), as a list of at most one; then the next best choices. */
  recommended?: ReforgePick[];
  alternatives?: ReforgePick[];
  /** Average gain of the recommended mark, and the chance the result beats the item now. */
  gain?: number;
  better?: number;
  bloodvials?: string[];
  recycle?: { chance: number; baseName: string };
  prices?: Record<string, string>;
}

export interface UniqueSuggestion extends Gain {
  /** The variant to pick (Prism of Belief's skill, Megalomaniac's notables...), for per-socket jewel suggestions. */
  variant?: string;
  name: string;
  baseName?: string;
  slot: string;
  levelRequirement?: number;
  price?: string;
  priceDivine?: number;
  listings?: number;
  gainPerDivine?: number;
  tradeUrl?: string;
}

export interface UniquesAdvice {
  league?: string;
  rates: Record<string, number>;
  slots: { slot: string; items: UniqueSuggestion[] }[];
}

export interface ShopSeller {
  account?: string | null;
  character?: string | null;
  /** "online", "afk", or absent when offline (instant-buyout sellers need not be online). */
  status?: string | null;
  language?: string | null;
  listed?: string | null;
  method?: string | null;
  /** "~b/o" (buyout), "~price" (asking price), "~fixed" ... */
  priceType?: string | null;
  stash?: string | null;
  position?: [number, number] | null;
  whisper?: string | null;
  buyNow: boolean;
  listedPrice?: string | null;
}

export interface ShopListing {
  slot: string;
  group?: string;
  name: string;
  baseName?: string;
  icon?: string;
  replaces?: string;
  verdict: "upgrade" | "sidegrade" | "downgrade";
  dpsPercent: number;
  ehpPercent: number;
  gain: number;
  price?: string | null;
  priceDivine?: number | null;
  gainPerDivine?: number | null;
  seller: ShopSeller;
  warnings: string[];
  reasons: string[];
  itemText: string;
}

export interface ShopSearchResult {
  league: string;
  slot?: string | null;
  buyNow: boolean;
  maxPrice?: number | null;
  tradeUrl: string;
  searched: number;
  listings: ShopListing[];
}

export interface BestInShop {
  league: string;
  maxPrice?: number | null;
  buyNow: boolean;
  best: ShopListing[];
  slots: { slot: string; headroom?: number; items: ShopListing[] }[];
  searched: { slot: string; listings: number; upgrades: number; tradeUrl?: string }[];
  errors: { slot: string; error: string }[];
}

export interface GemAdviceGem {
  index: number;
  name: string;
  support: boolean;
  level?: number;
  /** Level after items and jewels add theirs (Prism of Belief); only set when higher than `level`. */
  effectiveLevel?: number;
  bonusLevels?: number;
  quality?: number;
  enabled: boolean;
  problems: string[];
  worth?: Gain;
  levelUp?: Gain;
  qualityUp?: Gain;
  noEffect?: boolean;
}

export interface GemAdviceGroup {
  index: number;
  label: string;
  skills: string[];
  isMain: boolean;
  measuredOn: "skill" | "build";
  /** PoB can't work out this skill's damage (Herald of Ash), so its supports are only measured on the build. */
  uncalculated?: boolean;
  gems: GemAdviceGem[];
  swap?: { replace: string; index: number; with: string; tier?: number; gain: Gain; alternatives: (Gain & { name: string; tier?: number })[] };
  lineage?: Gain & { name: string };
}

export interface GemUpgrade {
  kind: "level" | "quality" | "swap";
  group: number;
  index: number;
  name: string;
  from?: number;
  to?: number;
  with?: string;
  gain: Gain;
  text: string;
}

export interface GemAdvice {
  metric: string;
  groups: GemAdviceGroup[];
  upgrades: GemUpgrade[];
  problems: { group: number; index: number; name: string; problem: string }[];
}

export interface SourceInfo {
  source?: string;
  character: boolean;
  league?: string;
  loadedAt?: number;
}

/** What the server is running: package version, git commit ("-dirty" if built with uncommitted changes), build time. */
export interface VersionInfo {
  version: string;
  commit: string | null;
  built: string | null;
  upstream: string | null;
}

// -- sockets (runes, soul cores, idols) -------------------------------------------------------------------

export interface SocketDelta {
  score: number;
  dpsPercent: number;
  ehpPercent: number;
  totemsDelta?: number;
  spiritDelta?: number;
}

export interface SocketOption extends SocketDelta {
  name: string;
  type?: string;
  limitId?: string;
  lines: string[];
  bonded?: string[];
  /** Lines PoB does not model (their effect isn't in the numbers). */
  unmodelled?: string[];
  /** Only legal after freeing a character-wide limit held in these sockets. */
  blockedBy?: { slot: string; socket: number; name: string }[];
}

export interface SocketWorth extends SocketOption {
  dead?: boolean;
  socketBound?: boolean;
}

export interface SocketInfo {
  index: number;
  current: string;
  worth?: SocketWorth;
  legalOptions?: number;
  bestGain?: number;
  alternatives?: SocketOption[];
}

export interface SocketSlot {
  slot: string;
  item: string;
  corrupted?: boolean;
  unique?: boolean;
  sockets: SocketInfo[];
}

export interface SocketAdvice {
  metric: string;
  note: string;
  slots: SocketSlot[];
}

export interface SocketPlanStep extends SocketDelta {
  slot: string;
  socket: number;
  from: string;
  to: string;
  lines: string[];
  unmodelled?: string[];
  pairedWith?: string;
  losesUnmodelled?: string[];
}

export interface SocketPlan {
  metric: string;
  steps: SocketPlanStep[];
  total?: SocketDelta;
  warnings: string[];
  note: string;
}

/** One castle of the Conquerors of Wraeclast war (GET /castles). */
export interface CastleInfo {
  index: number;
  block_x: number;
  block_y: number;
  faction: string | null;
  account: string | null;
  captured: string | null;
  held_hours: number | null;
  relative_strength: number | null;
  commanders: number;
  adjacent: number[];
  enemy_neighbours: number[];
  frontline: boolean;
  flags: string[];
  profiles: { ninja: string; official: string } | null;
}

export interface CastleArea {
  name: string;
  level: number;
  description: string;
  bosses: string[];
  monsters: string[];
}

export interface CastleWar {
  league: string;
  updated: string | null;
  summary: {
    castles: number;
    factions: Record<string, { castles: number; commanders: number; frontline: number }>;
    flagged: { index: number; flags: string[] }[];
    top_holders: { account: string; castles: number }[];
    most_contested: number[];
    latest_captures: number[];
  };
  castles: CastleInfo[];
  areas: Record<string, CastleArea>;
  /** Castle art files installed on the server (GGG's art, extracted locally; empty in public builds). */
  art: string[];
  note: string;
}

/** One passive's value on its own (tree heatmap). Taken: what refunding it would cost, as a positive number. */
export interface NodePower {
  id: number;
  taken?: boolean;
  dps: number;
  ehp: number;
  points: number;
  /** Untaken notables/keystones: the whole path to them. */
  pathDps?: number;
  pathEhp?: number;
  unread?: boolean;
}

/** A typical roll of a common stat and what it adds. */
export interface StatValue {
  text: string;
  label: string;
  unit: number;
  unitMax?: number;
  dpsPercent: number;
  ehpPercent: number;
}

export interface CalcsCell {
  text: string;
  ref?: string;
  breakdown?: boolean;
}

export interface CalcsSection {
  id: string;
  group: number;
  color?: string;
  width: number;
  subsections: { label: string; extra?: string; rows: { label?: string; color?: string; cells: CalcsCell[] }[] }[];
}

export interface CalcsData {
  skill?: string;
  mode: "UNBUFFED" | "BUFFED" | "COMBAT" | "EFFECTIVE";
  hasMinion: boolean;
  sections: CalcsSection[];
}

export type CalcsBreakdownSection =
  | { type: "text"; lines: string[] }
  | { type: "table"; label?: string; footer?: string; cols: { key: string; label: string; right?: boolean }[]; rows: Record<string, string>[] };

export interface CraftTier {
  id: string;
  tier: number;
  level: number;
  affix?: string;
  lines: string[];
}

export interface CraftFamily {
  type: "Prefix" | "Suffix";
  family: string;
  tiers: CraftTier[];
}

export interface CraftMods {
  base: { name: string; type: string; subType?: string; level?: number; implicits: string[] };
  itemLevel: number;
  families: CraftFamily[];
}

export interface Headline {
  dps: number;
  ehp: number;
  life: number;
  es: number;
}

export interface SinceImport {
  baseline: Headline & { label: string; at: number };
  now: Headline;
}
