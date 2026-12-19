# PoB-Enhanced changelog

Versions of the enhanced layer (engine API, MCP server, REST API, web UI). The upstream Path of Building changes
are in `CHANGELOG.md`. The version number lives in `python/pyproject.toml`.

## Unreleased

- **Passive heatmap.** A Heatmap toggle in the Tree toolbar makes passives glow by what they add, with a ranked list
  beside it: "Best to take" (value per point for the whole path) or "Taken, weakest first", where notables that add
  nothing are marked red. Click a row to jump to the node. `GET /api/power/nodes`.
- **Calcs tab.** PoB's own calculation sections, with the Effective / In combat / Buffed / Unbuffed modes, minion
  stats and a filter. Click a value for PoB's breakdown, including each modifier's source. `GET /api/calcs`,
  `GET /api/calcs/breakdown`.
- **Stat value** (Upgrades): what one typical roll of each common stat adds to DPS and EHP, and roughly how much of
  it +10% would take. `GET /api/power/stats`.
- **Gear cards show what the build loses without the item**, and get a "Weighted search" trade link (every stat
  weighted by its value to the build; it opens in your signed-in browser) and a Budget that caps both searches. "Adds #
  to # Fire Damage" now reads as an average.
- **Craft** (on each gear card): pick a base, up to 3 prefixes and 3 suffixes from its real mod pool, tiers and
  rolls, see the verdict for the build as you go, then equip it or copy its text. `GET /api/craft/mods`.
- **Since import**: the sidebar shows how far DPS and EHP have moved since the build was imported, opened or updated.
  `GET /api/since-import`.
- **Cyclone gains the element of the ground it spins over** (Config: ignited, chilled or shocked ground), and Wake of
  Destruction's shocked ground is read. (`patches/poe2/0008`)
- **Quest rewards are no longer counted twice.** Importing drops custom modifier lines that repeat a quest reward the
  Config already grants, and Build check flags them.

- **War tab: the Conquerors of Wraeclast castle war, live.** GGG's new castles API, drawn as the atlas grid: every
  castle coloured by faction, sized by commanders, its brightness from relative strength, front-line castles ringed and
  flagged ones (blood moon, under attack) marked. A castle shows its holder, how long they have held it, its neighbours,
  and the faction castle's boss and monsters from PoB's data. Links go to the holder's poe.ninja and pathofexile.com
  profiles, and a share code pasted there opens in Compare. Refreshes every 3 minutes; HC league too. New MCP tool
  `castles` (filter by faction, holder, front line or flags; sort by contested, weakest, strongest, recent...) and
  `GET /api/castles`.
- **The War map shades each faction's territory** (the blocks nearest its castles) and pulses castles under attack.
  If GGG's castle art has been extracted from a local game install into the data folder (`castle-art/`), markers use
  the game's castle icon and blood moon badge, and castles show their faction's town painting. The art is never in
  the repo or images; `GET /api/castles/art/{name}` serves it when present, and `/api/castles` lists what's there.
- **Path of Building 0.26.0** (upstream `dev` at 732031fad): Enfeeble works again, Soul Eater gives 1% attack, cast and
  warcry speed per stack (the 1.0 value), the Fox Idol no longer counts itself, Flame Breath's attack speed, Shock and
  Awe, Scrap Collector and the Mud Burrower spectre are fixed. Corrupting Cry's Corrupted Blood stacks are gone from
  Config until upstream reworks them. Trade price checks assume you'll add quality to what you buy.
- **Path of Building 0.26.0** (upstream `dev` at 01b8050f8): skill tags (attack, melee, projectile, area, duration...)
  now come from the game's skill data, not hand-kept lists, so more skills pick up the right supports and passives.
  Herald buffs no longer borrow your weapon's attack speed, and Herald of Ash's buff no longer counts as dealing damage:
  gem advice judges its supports by what they do for the build.

## 0.2.5 (2026-12-15): six acts, your level and your points

- **Quest rewards are the six acts of 1.0.** Config listed the 0.5 interludes and epilogue; it now has Acts 5 and 6
  (Act 5: 5% maximum life in the Cisterns and +40 Spirit from the Gemcrust Skull), and Act 4's points come from
  Omniphobia. Still 24 passive points and 100 Spirit, but PoB's point estimate now follows the 1.0 acts. Importing from a
  character page sets the Act 5 rewards too. Saved picks for Acts 1–4 are kept. (`patches/poe2/0007`)
- **Shopping stays at your level.** Trade searches, trade links and unique suggestions only show items the character
  can equip now (the site's level filter; a listing's own requirement, runes included, is read too). Checking an item
  above your level warns "Needs level 76: the character is level 64".
- **Your ascendancy shows in the centre of the tree**, on its artwork, as in the game and the official planner. Its
  passives used to be drawn far below the tree, where Fit never showed them.
- **Path of Building 0.26.0** (upstream `dev` at 3d6df1a66): 1.0 changes to several gems and Brutality, more Knight and
  Master at Arms passives read, fixed attack times, 1.0 trade stats and item rolls kept on items with runes.
- Skills a weapon or shield grants by itself (Parry, Dagger Stab) are found for each hand and use your level. Parry
  used to stay at level 1.
- New upstream fix `patches/poe2/0006`: a choice passive without a pick no longer grants every option's skill.
- **Import from your poe.ninja character page with one click.** poe.ninja keeps its character API for its own site, and
  profile links stopped working. Import now has a bookmark to drag to the bookmarks bar: pressed on a character page, it
  opens PoB-Enhanced with the page's Path of Building code. Skills, supports and weapons missing from that code are
  filled in from the page. Gem quality isn't listed there. New `POST /api/build/import-page`.
- **Quest rewards come along from poe.ninja.** Its Path of Building code has them all switched off, so the bookmark now
  reads them from the page. Where the game doesn't report which reward you picked, the import asks, and remembers it for
  the next update. Rewards PoB doesn't list yet go into Custom modifiers. Bookmarks made before this need replacing.
- **Ring checks look at both rings at once.** Checking a ring shows what it would do in each ring slot side by side and
  says which one to replace, or to keep both. Equipping a ring without naming a slot, and the stat list under the check,
  now use that slot instead of always Ring 1. `check_item` returns `slots`, `recommended` and `advice` for rings.
- **Reforge advice marks one modifier.** A reforge changes one prefix or suffix, but the advice could tell you to mark
  two and rolled them together. It now names the single best modifier to mark (a two-line hybrid counts as one), with
  the next best as alternatives, and trying a result on the item accepts one change.
- **Points you really have.** PoB guesses passive points from the level as if every quest that gives points were done,
  and can't see ascendancy trials, so the build check and advisor could count points you don't have and suggest
  ascendancy passives that are still locked. An import from the game now records the points the character has spent, and
  the header's Passives / Ascendancy counts can be clicked to set them. The advisor only spends ascendancy points known to
  be free, and an estimate is only a hint. New `GET|PUT /api/tree/points` and MCP tool `set_points`.
- **Class-dependent passives show your class's version on the tree.** 1.0 has 175 passives that change for some classes
  (a Duelist's Feel no Pain is Effortless Grace). Their stats were already right; the tree now draws their name and icon
  for the build's class too.
- Custom modifiers can be seen and changed again after a reload, undo or restart, and stay when a character is updated.
- A poe.ninja link that can't be read says what to do instead of showing a 404.
- **Gem advice only suggests supports you can get.** PoB's data keeps supports that 1.0 removed (Bleed, Poison, Armour
  Break and more) and unreleased ones; these are no longer suggested or searchable, and are flagged when a build still
  uses one. Suggestions show the support's tier.
- Skills whose damage PoB can't calculate, such as Herald of Ash, no longer get gains of millions of percent.
- **The tree asks which attribute you took** instead of making every +5 attribute passive Strength, also for those on
  the way to another passive and for the advisor's and guide's Allocate buttons. Click an allocated one to change or
  refund it. `POST /api/tree/allocate` and the MCP tool `allocate_passives` take `attribute`.
- `skills.add` can add gems to an existing group, such as supports for a skill an item grants.

## 0.2.4 (2026-12-12): Path of Exile 2 1.0

- **Path of Building 0.25.0** plus its post-release fixes (upstream `dev` at 868135ae4): the 1.0 passive tree, the
  Duelist and Shadow classes with Knight, Master at Arms, Assassin and Infiltrator, and the 1.0 items, gems and mods.
  PoB itself does not have every 1.0 gem yet.
- **Choice passives.** Some 1.0 passives hold several effects and you pick one (Lessons in War: Redblade, Mutewind or
  Brinerot). Pick it on the Tree tab, with `set_passive_choice` or `POST /api/tree/choice`. Picks are kept in share
  codes, official tree links and when a guide's tree is applied. A passive that needs another pick says which one.
- **Reforging** (Upgrades tab, `reforge_advice`): which modifiers of a worn or pasted rare to replace with a Forgemark,
  which material, its price, the average gain and the odds of a better item. An outcome can be tried on the item in the planner. Odds treat every tier as equally
  likely (PoB has no 1.0 weights). Bloodforged modifiers are named but not measured.
- **Old builds move to the 1.0 tree** with one click or `convert_tree`. The result lists passives that were lost or
  changed and jewels that came out, and it can be undone.
- **Stats PoB can't read are marked** on passives (`unread`), in comparisons and in guide steps. The advisor lists nearby
  ones under "Can't be measured" and no longer suggests refunding them.
- **The current character and workspace** are named next to the logo and in the browser tab. The button switches between
  workspaces, showing the character in each.
- Fixed: opening a workspace could briefly show an empty build while the saved one was loading.
- Fixed: builds imported from a league that has ended use the current league for prices and trade searches.
- Fixed: `add_skill_group` accepts "Fireball 20/0", as its description says.
- **Weapon set 3** for builds that have it: allocating passives, gear slots and the unspent point count.
- Guide files from the 1.0 planner: charm slots are matched, and the Guide tab says which passives the file leaves
  unlinked and which choice passives it doesn't give an effect for (`disconnected`, `undecided`, `skipped`).
- 1.0 tree artwork; `scripts/build_tree_art.py` reads the new WebP sheets.
- Fixed: official tree links of some ascendancies (Pathfinder) opened without the ascendancy in GGG's planner.
- Leagues, prices and Forgemark prices use poe.ninja's public economy API, with conditional requests.
- Gear advice and base search use display names again (1.0 data keys bases by metadata id).
- New upstream fix `patches/poe2/0005`: item quality reaches the skills the item grants. 0002 was fixed upstream.
- The game fact library is updated for 1.0 and has a new crafting file.

## 0.2.3 (2026-11-05)

- Item check returns `unsupported`, the mod lines PoB can't parse, as its comments always said it did (it was computed
  but never returned). Its test now uses a genuinely unparseable line.

## 0.2.2 (2026-11-05)

- **Fixed: item checks dropped your off hand.** Putting a Sceptre in Weapon 1 in a what-if made PoB ignore the Focus (it
  treats weapon types missing from its table as two-handed), so checking a Sceptre against your own cost a spell build
  roughly half its damage, chaos resistance and Energy Shield, and every Sceptre verdict was too harsh. New upstream
  fix `patches/poe2/0004`. The patch loader now also covers files PoB loads with `require` (CalcSetup), which it
  silently skipped before.
- Explain: each mod line is measured on a parsed copy of the item with a control run, and flagged approximate when the
  copy doesn't reproduce the real item.
- **Why did this skill change?** Click a skill row in the item check to see the mod lines of the replaced item that carry
  its damage (what you lose), the new item's lines that bring some back, and the stats that moved (damage per hit by
  type, speed, crit). New `explain_item_change` MCP tool and `POST /api/items/explain`; the REST check now echoes the
  item text.
- Item check: replacing an item that grants a skill (Sacred Flame's Purity of Fire) no longer reports the skill as lost
  when the new item grants it too.
- **Jewel plan** (Jewels tab, `suggest_unique_jewels` -> `plan`): jewels are picked one after another and
  re-measured with the earlier picks in place (Heart of the Well then Prism of Belief is worth far more than each
  alone). Each unique is used once, a unique you already wear stays where it is, and Limited-to-1 uniques you wear are
  no longer suggested for other sockets.
- **Item-created jewel sockets** (e.g. gloves with Cadigan's Epiphany): listed on the Jewels tab and in `gear.slots`
  as `itemSocket`. Only rare or magic jewels fit them (PoB and the game refuse uniques), so no unique is suggested
  there, and the slot's trade search is for a rare jewel.
- Gem advice shows levels added by items and jewels (`effectiveLevel`, `bonusLevels`), e.g. Prism of Belief's
  "+3 to Level of all Grim Pillars Skills".
- Merged upstream Path of Building PoE2 `dev` up to bb52d6b36 (rune mods, gem quality breakdowns, radius jewel and
  crash fixes, Geofri's Sanctuary and Sunken Vessel, updated 0.5 tree data). The three earlier `patches/` still apply and are
  still needed.
- Tree artwork regenerated for upstream's padded texture sheets; `scripts/build_tree_art.py` reads the new
  `{x, y, w, h, layer}` coordinates and crops to them. The tiled tree background is gone, as in upstream.

## 0.2.1 (2026-11-05)

- **Best in shop** (Shop tab, `best_in_shop` MCP tool, `/api/gear/best-in-shop`): searches the trade site for what is
  actually listed (rares too) for the slots with most headroom, runs every listing through `check_item`, and keeps
  the real upgrades. The anonymous trade API refuses weighted-sum queries, so the weights become "at least N of the
  top mods", sampled from cheap to dear; PoB does the ranking.
- Every **Search trade** button (gear and jewel slots, uniques, jewel highlight, rare designer) now opens a window
  with live listings measured in the build, with "Open on trade site" as the fallback (`shop_search` MCP tool,
  `POST /api/gear/shop`).
- Seller details on every listing: account, character, online/AFK, how long ago it was listed, price type, stash
  tab and position, and a copy-whisper button.
- **Buy now only** filter (instant-buyout listings) on Best in shop and in the trade search window.
- Totem cap: "Your Totem Limit is doubled" now doubles the whole limit ((2 + 1) x 2 = 6 for Spell Totem with Unnamed
  Heartwood), not just the base.

## 0.2.0 (2026-10-24)

- Version tracking: the web UI header, `/api/version`, `/api/health` and the MCP server info report the version, git
  commit and build time. `scripts/build-image.sh` stamps images; `scripts/check-deployed.sh` compares a running
  server with the checkout.
- Advisor: normal points no longer route through weapon set nodes (the game refuses them). Steps the guide takes with
  weapon set points say so and are allocated as weapon set points.

## 0.1.0

- Headless engine, MCP server, REST API and web UI.
