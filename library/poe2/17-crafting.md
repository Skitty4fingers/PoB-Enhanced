# Crafting

How to improve one item with currency. Use it when a build is held back by one
weak slot. Written for 1.0 from maxroll's crafting guide and poe2db's crafting
pages. Parts with one source say so.

## Item rules that decide every craft

- A magic item holds 1 prefix and 1 suffix. A rare holds up to 3 of each.
- **Item level sets which tiers can roll.** Check the base's item level before
  spending anything on it.
- Each base has its own modifier pool, set by its attributes.
- An item holds **one crafted modifier**, such as an essence's guaranteed line,
  and normally one desecrated modifier.
- A **corrupted** item cannot be changed again. Finish an item before
  corrupting it.

## Currency orbs

| Orb | Does |
|---|---|
| Transmutation | Normal to magic, with 1 modifier |
| Augmentation | Adds 1 modifier to a magic item |
| Regal | Magic to rare, adding 1 modifier |
| Alchemy | Normal or magic to rare, with 4 modifiers |
| Exalted | Adds 1 modifier to a rare |
| Chaos | Removes 1 modifier from a rare and adds 1 |
| Annulment | Removes 1 random modifier |
| Divine | Rerolls the numbers of existing modifiers |
| Vaal | Corrupts the item, with an unpredictable result |
| Fracturing | Locks one modifier on a rare that has at least 4 |
| Chance | Normal to unique, or destroys the item |

**Greater and Perfect orbs** set a minimum modifier level. Transmutation and
Augmentation: Greater 44, Perfect 70. Regal, Exalted and Chaos: Greater 35,
Perfect 50. They are worth most on rings and amulets.

## Essences

Lesser, normal and Greater essences turn a magic item into a rare with one
guaranteed modifier. Perfect essences and the special ones (Hysteria,
Delirium, Horror, Insanity) work on a rare: they remove a random modifier and
add the guaranteed one. The guaranteed line is the item's one crafted modifier.

No regular essence gives movement speed. Essence of Hysteria can add 30% to
boots, so most boots start from a base that already has it.

## Omens

An omen changes what the next matching orb does, and is used up by it. The ones
that matter most:

- **Greater Exaltation** — the next Exalted Orb adds 2 modifiers.
- **Sinistral / Dextral Exaltation** — the next Exalted Orb adds only a prefix /
  only a suffix.
- **Sinistral / Dextral Erasure** — the next Chaos Orb removes only a prefix /
  only a suffix.
- **Whittling** — the next Chaos Orb removes the lowest-level modifier.
- **Catalysing Exaltation** — uses a ring or amulet's catalyst quality to bias
  the next Exalted Orb.

## Desecration (abyss crafting)

Abyssal bones desecrate an item: collarbones for amulets, rings and belts,
jawbones for weapons and quivers, ribs for armour, a cranium for jewels.

1. A rare with a free slot gains a hidden desecrated modifier. A rare with six
   modifiers loses one at random to make room.
2. At the Well of Souls, reveal it and pick one of three options.
3. Omens shape it: Abyssal Echoes rerolls the three options once; Sinistral /
   Dextral Necromancy limits it to a prefix / a suffix.

Body armour, gloves, boots and helmets have no exclusive desecrated prefixes.
The options shown can still include normal modifiers.

## Reforging (new in 1.0)

Reforging replaces modifiers you choose on a **rare** item with random new ones.
The new ones are **fractured**: nothing can change them again.

1. Use a material on the item and pick the modifier to replace. It becomes a mark.
2. Mark every modifier you want gone. **An item can be reforged only once.**
3. Reveal the marks at the Reforging Bench (Varric, from the Act 1 quest Forged in
   Blood). Each turns into a random modifier the base can roll.

| Mark | Weapon, quiver | Armour, belt | Amulet, ring | Rolls |
|---|---|---|---|---|
| Forgemark | Crimson Iron | Scarlet Hide | Vermilion Gold | Any level; items up to item level 64 |
| Greater | Sanguine Iron | Incurable Hide | Auric Gold | Modifier level 35+ (one source) |
| Perfect | Sovereign Iron | Undying Hide | Eternal Gold | Modifier level 50+ (one source) |
| Upgrading | Crimson Copper | Crimson Leather | Crimson Silver | Same modifier, one tier higher; items up to item level 35 |

- **Raw Bloodstone** does the same for jewels.
- **Bloodvials** replace one suffix with a special Bloodforged modifier: Komaki for
  weapons, Eldra for armour, Rithva for amulets and rings, Sevira for amulets and
  belts. The full list of those modifiers is not published, and PoB has none.
- Desecrated modifiers can't be fractured.
- Materials come mostly from castle treasuries.

Use `reforge_advice`: it measures each modifier against everything that could
replace it. A modifier that does nothing for the build is a free gamble. One that
carries the item is not.

## The Forgemaster's Bench (3 to 1)

The old Reforging Bench got this name in 1.0. It is in Act 3 (Molten Vault).
No source reports a change to its recipes:

- Three magic or rare items of the **same base and rarity** give a new one,
  unidentified, at the **lowest item level** of the three. None may be corrupted.
- One Ruby, one Emerald and one Sapphire give a Diamond.
- Three of the same unique give a new roll of it.
- Three waystones of one tier give one of the next. Three of one rune give the
  next grade. Three of one liquid emotion give the next tier.
- Three of one essence, catalyst or soul core give a random one.

## Resistances and jewels (one source)

Fluxes swap a resistance to another element: Blazing to fire, Chilling to cold,
Crackling to lightning, Void to chaos. Liquid emotions work like essences on
jewels: they remove a modifier and add a guaranteed one. A jewel holds 2
prefixes and 2 suffixes.

## Routes that work without trading (one source)

1. Keep a magic or rare drop with a good base and one strong modifier.
2. Augmentation or Regal, then a Greater Essence for a guaranteed line.
3. Exalted Orb for the next slot, then desecrate the last one.
4. Use a Chaos Orb to repair a bad rare, and accept the gamble.
5. Fill quality before corrupting; 20% is the usual target.

## Craft or buy (one source)

Buy a base with the hardest modifier already on it, such as boots with 30% or
more movement speed, and finish it with essences and desecration. Buy a
finished rare when the key stat is rare and the base already has two or three
good modifiers. Compare an omen's price with a second Perfect orb before using
it.

## Advising on crafting

1. **Name the slot and the missing stat** first. A craft is a plan to add one
   line.
2. **Check the item level** against the tier the build needs.
3. **Count open prefixes and suffixes.** An Exalted Orb on a rare with no open
   slot of the right kind cannot add the line.
4. **Respect the one crafted modifier.** An essence line uses it up.
5. **Never corrupt an unfinished item.**

## Sources

- maxroll, How to Craft in Path of Exile 2
  (maxroll.gg/poe2/resources/how-to-craft-in-path-of-exile-2, updated 11
  December 2026 for 1.0), read 2026-12-12.
- poe2db's Crafting, Currency, Essence, Omen and Desecrated Modifiers pages
  (poe2db.tw/us/Crafting and linked pages), read 2026-12-12. They carry no
  version stamp.
- Reforging: item texts on poe2db (Sanguine Iron and the other materials), the
  1.0.0 patch notes as posted by maxroll, and guides by playera and games.gg,
  read 2026-12-12. The Forgemaster's Bench: maxroll's Reforging Bench guide,
  updated 11 December 2026.
- The Mobalytics crafting guides (crafting basics, abyss crafting, SSF
  crafting) were not read: the site blocks automated fetches. They would give
  the routes and craft-or-buy sections a second source.
