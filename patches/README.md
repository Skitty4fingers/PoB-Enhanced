# Upstream fixes

Fixes for Path of Building bugs that upstream has not merged yet. `src/` stays exactly as upstream ships it: before
the engine starts, `pob2.patches` copies each patched file from `src/` into `.patched/`, applies these patches to
the copy, and records a hash of the original. The engine's boot (`engine/pobapi/boot.lua`) loads the patched copy
in place of the original, and ignores it when the original in `src/` has changed since (after an upstream update),
so a stale copy never masks new upstream code. Regenerate by restarting the engine, or run:

```bash
uv run --directory python python -m pob2.patches
```

A patch that no longer applies (upstream changed those lines or fixed the bug) is skipped with a warning; delete it
once upstream has the fix.

| Patch | Bug |
|---|---|
| `poe2/0001-Fix-Fist-of-War-…` | Fist of War, Ancestral Empowerment and Ancestral Call wrote their damage multiplier to the wrong output table, so slam builds lost the whole ancestral boost (about 24% on a Supercharged Slam build) |
| `poe2/0003-Fix-the-Trader-…` | The trader looked up `recipes` instead of `recipe`, so every Megalomaniac listing scored as no change |
| `poe2/0004-Do-not-treat-Sceptres-…` | A what-if with a Sceptre in Weapon 1 dropped the off hand (PoB treats weapon types missing from `data.weaponTypeInfo` as two-handed), so swapping a Sceptre for an identical one cost a spell build its Focus: about half its damage on a Threaded Light build |
| `poe2/0005-Apply-item-quality-…` | Skills granted by an item ignored the item's quality, so a Shrine Sceptre's quality never reached its Purity skill (upstream PR 2577) |
| `poe2/0006-Do-not-grant-…` | A choice passive without a pick gave the build every option at once, so a Master at Arms got all three Formative Years skills (upstream PR 2793 introduced it, in 0.26.0) |
| `poe2/0008-Give-Cyclone-…` | Cyclone's "gain 50% of damage as extra damage of the ground's element" was unmapped and Wake of Destruction's Shocked Ground wasn't parsed, so a Cyclone over shocked ground lost a third of its damage. Adds Config checks for ignited, chilled and shocked ground (Wake of Destruction sets shocked by itself) |

0002 (Node Power) was dropped when upstream 0.25.0 fixed it. Patches 0001, 0003 and 0005 (0007 there) come from [PoB Redux](https://github.com/pobredux/pob-redux) (`patches/poe2/`), MIT licence,
Copyright (c) 2026 Judd.
