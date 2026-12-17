"""MCP server exposing a live Path of Building 2 build to AI agents.

Run:  uv run --directory python pob2-mcp        (stdio transport)
      uv run --directory python pob2-mcp --http (streamable HTTP on 127.0.0.1:8765/mcp)
"""

from __future__ import annotations

import argparse
import functools
import inspect
import logging
import sys
from typing import Annotated, Any, Literal

import httpx
from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

from pob2 import library as game_library
from pob2 import workspaces
from pob2.codec import CodecError
from pob2.engine import EngineError
from pob2.service import PoBService
from pob2.version import __version__

log = logging.getLogger("pob2.mcp")

INSTRUCTIONS = """\
Path of Building 2 (Path of Exile 2 build planner) running headless. Each workspace has one live build.
Typical flow: load_build (share code / pobb.in link / XML) or new_build -> get_build_overview ->
inspect with get_stats, list_skills, list_items, get_passive_tree -> evaluate changes with
compare_item / compare_passives BEFORE applying them with equip_item / allocate_passives ->
export_build to hand the result back as a share code.
To optimise toward a guide, load its PoE2 BuildPlanner .build file with load_reference_build, then use
compare_to_reference (passive/skill/gear gaps) and reference_impact (ranked next steps by gain per point).
get_advice says where the next point goes, which point to move and which attribute nodes to switch.
BEFORE recommending that the user buy, equip or swap any item, call check_item and report its verdict, warnings
(Spirit, totems, attribute requirements) and every damage skill. Never compare raw TotalDPS for totem skills: PoB
reports totem DPS per totem; check_item/get_budget count the totems the Spirit budget can actually keep up.
gear_advice, shopping_advice and gem_advice cover items, jewels, uniques to buy and gems; best_in_shop and shop_search
measure what is really listed on the trade site (rares too); refresh_build re-imports.
Stat values are PoB's calculated numbers for the current configuration (see list_config);
enemy conditions and buffs in the config strongly affect DPS.
Game facts PoB doesn't know (points per level, gem tiers, Spirit, caps) are in the library tool.
castles shows the live Conquerors of Wraeclast castle war: holders, factions, strength, and each castle's boss.
Every change is undoable: checkpoint before experimenting, then undo / restore_history to go back. The user sees the
same live build in the web UI (/w/<workspace>, matching ?w=<workspace> on this endpoint). save_build keeps a named
copy in the workspace's library (list_saved_builds).
"""

mcp = MCPServer("pob2-enhanced", title="Path of Building 2", instructions=INSTRUCTIONS, version=__version__)

READ = ToolAnnotations(readOnlyHint=True, idempotentHint=True, openWorldHint=False)
WRITE = ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False)
REPLACE = ToolAnnotations(readOnlyHint=False, destructiveHint=True, openWorldHint=False)

NodeIds = Annotated[list[int], Field(description="Passive node ids (from search_passives or get_passive_tree)")]


def request_workspace(ctx: Context | None) -> str | None:
    """Workspace named by the HTTP request carrying this MCP message (?w=<name> or an X-PoB-Workspace header)."""
    try:
        request = ctx.request_context.request if ctx is not None else None
    except ValueError:
        return None  # outside a request
    if request is None:
        return None  # stdio
    params = getattr(request, "query_params", None) or {}
    headers = getattr(request, "headers", None) or {}
    return params.get("w") or headers.get("x-pob-workspace")


def tool(annotations: ToolAnnotations) -> Any:
    """Register a tool that runs against the caller's workspace and surfaces engine/codec errors as tool errors."""

    def decorator(fn: Any) -> Any:
        @functools.wraps(fn)
        def wrapper(*args: Any, pob_ctx: Context | None = None, **kwargs: Any) -> Any:
            try:
                name = request_workspace(pob_ctx) or workspaces.current_workspace.get()
                with workspaces.use(name):
                    return fn(*args, **kwargs)
            except (EngineError, CodecError, httpx.HTTPError, ValueError, OSError) as exc:
                raise ToolError(str(exc)) from exc

        # Ask the SDK to inject the request Context as `pob_ctx` (it is not part of the tool's input schema).
        sig = inspect.signature(fn, eval_str=True)
        ctx_param = inspect.Parameter("pob_ctx", inspect.Parameter.KEYWORD_ONLY, default=None, annotation=Context)
        wrapper.__signature__ = sig.replace(parameters=[*sig.parameters.values(), ctx_param])  # type: ignore[attr-defined]
        wrapper.__annotations__ = {**fn.__annotations__, "pob_ctx": "Context"}
        return mcp.tool(annotations=annotations)(wrapper)

    return decorator


def svc() -> PoBService:
    """The live build of the current workspace (see pob2.workspaces)."""
    return workspaces.current()


# -- build -----------------------------------------------------------------------------------------


@tool(REPLACE)
def load_build(
    source: Annotated[
        str, Field(description="PoB share code, build XML, or a pobb.in/pastebin/poe.ninja/Maxroll/poe2db/Rentry link")
    ],
) -> dict[str, Any]:
    """Load a build, replacing the active one. Returns basic build info."""
    return svc().load(source)


@tool(REPLACE)
def new_build(
    class_name: Annotated[str | None, Field(description="e.g. Witch, Ranger, Warrior, Sorceress")] = None,
    ascendancy: Annotated[str | None, Field(description="e.g. Infernalist, Deadeye")] = None,
    level: Annotated[int | None, Field(ge=1, le=100)] = None,
) -> dict[str, Any]:
    """Start an empty build, replacing the active one."""
    return svc().new_build(class_name, ascendancy, level)


# -- history and saved builds ----------------------------------------------------------------------


@tool(WRITE)
def undo() -> dict[str, Any]:
    """Undo the last change to the build (yours, the user's or another agent's). Returns the remaining history."""
    return svc().undo()


@tool(WRITE)
def redo() -> dict[str, Any]:
    """Redo the last undone change."""
    return svc().redo()


@tool(READ)
def get_history() -> dict[str, Any]:
    """Undo/redo entries, newest first: what each change was and when."""
    return svc().history()


@tool(WRITE)
def checkpoint(label: Annotated[str, Field(description="Name for this point, e.g. 'before respec'")]) -> dict[str, Any]:
    """Remember the build as it is now, to come back to with restore_history after experimenting."""
    return svc().checkpoint(label)


@tool(WRITE)
def restore_history(entry_id: Annotated[int, Field(description="id from get_history")]) -> dict[str, Any]:
    """Go back to the build as it was at a history entry (a checkpoint, or before a change). Undoable."""
    return svc().restore_history(entry_id)


@tool(WRITE)
def save_build(
    name: Annotated[str | None, Field(description="Name in the library (default: the build's name)")] = None,
) -> dict[str, Any]:
    """Save a copy of the current build to the user's library. The same name overwrites."""
    return svc().save_build(name)


@tool(READ)
def list_saved_builds() -> list[dict[str, Any]]:
    """The user's saved builds (id, name, class, level, main skill, when saved), newest first."""
    return svc().saved_builds()


@tool(REPLACE)
def open_saved_build(build_id: Annotated[str, Field(description="id from list_saved_builds")]) -> dict[str, Any]:
    """Open a saved build, replacing the active one (undoable)."""
    return svc().open_saved_build(build_id)


@tool(REPLACE)
def delete_saved_build(build_id: Annotated[str, Field(description="id from list_saved_builds")]) -> dict[str, str]:
    """Delete a saved build from the library. This cannot be undone."""
    svc().delete_saved_build(build_id)
    return {"deleted": build_id}


@tool(READ)
def get_build_overview() -> dict[str, Any]:
    """Class, level, main skill, sidebar stats, skill groups, equipped items and non-default config."""
    return svc().overview()


@tool(READ)
def export_build(include_xml: bool = False) -> dict[str, Any]:
    """Export the active build as a PoB share code (importable in Path of Building / pobb.in)."""
    result = svc().export()
    return result if include_xml else {"code": result["code"]}


@tool(WRITE)
def set_character(
    level: Annotated[int | None, Field(ge=1, le=100)] = None,
    class_name: str | None = None,
    ascendancy: str | None = None,
) -> dict[str, Any]:
    """Change character level, class or ascendancy. Changing class resets the passive tree."""
    return svc().set_character(level, class_name, ascendancy)


@tool(WRITE)
def set_points(
    passive: Annotated[int | None, Field(ge=0, le=200, description="Passive points the character has")] = None,
    ascendancy: Annotated[int | None, Field(ge=0, le=8, description="Ascendancy points unlocked")] = None,
    clear: Annotated[bool, Field(description="Go back to PoB's estimate")] = False,
) -> dict[str, Any]:
    """Set how many points the character really has. PoB estimates passive points from the level (assuming every
    point quest is done) and can't know ascendancy trials; an import from the game records what is allocated. The
    advisor only spends ascendancy points known to be free."""
    return svc().set_points(passive, ascendancy, clear)


@tool(READ)
def list_classes() -> list[dict[str, Any]]:
    """All classes and their ascendancies."""
    return svc().call("data.classes")


# -- stats -----------------------------------------------------------------------------------------


@tool(READ)
def get_stats(
    keys: Annotated[
        list[str] | None,
        Field(description="Specific output keys, e.g. ['TotalDPS','Life','FireResist']. Omit for all scalar stats."),
    ] = None,
) -> dict[str, Any]:
    """Raw calculated output values for the current build and main skill."""
    return svc().call("stats.get", keys=keys)


@tool(READ)
def get_stat_summary() -> dict[str, Any]:
    """The formatted sidebar stats (DPS, defences, resistances, costs) as shown in PoB."""
    return svc().call("stats.summary")


# -- skills ----------------------------------------------------------------------------------------


@tool(READ)
def list_skills() -> list[dict[str, Any]]:
    """Skill groups (socket groups) with gems, which group is the main skill, and active skills."""
    return svc().call("skills.list")


@tool(WRITE)
def add_skill_group(
    gems: Annotated[
        list[str],
        Field(
            description="Gem names, active skill first then supports. "
            "Optionally 'Name level/quality', e.g. 'Fireball 20/0'"
        ),
    ],
    label: str | None = None,
    make_main: bool = True,
) -> dict[str, Any]:
    """Add a skill group. Unrecognised gem names are reported in 'warnings' with suggestions."""
    return svc().call("skills.add", gems=gems, label=label, makeMain=make_main)


@tool(WRITE)
def set_main_skill(
    group: Annotated[int, Field(description="Skill group index from list_skills")],
    skill: Annotated[int | None, Field(description="Active skill index within the group")] = None,
) -> dict[str, Any]:
    """Choose which skill group (and active skill) the DPS calculations are for."""
    return svc().call("skills.set_main", group=group, skill=skill)


@tool(WRITE)
def set_skill_group_enabled(group: int, enabled: bool) -> dict[str, Any]:
    """Enable or disable a skill group (e.g. toggle an aura or buff)."""
    return svc().call("skills.set_enabled", group=group, enabled=enabled)


@tool(ToolAnnotations(destructiveHint=True, openWorldHint=False))
def remove_skill_group(group: int) -> list[dict[str, Any]]:
    """Remove a skill group. Returns the remaining groups."""
    return svc().call("skills.remove", group=group)


@tool(READ)
def search_gems(query: str = "", support: bool | None = None, limit: int = 30) -> list[dict[str, Any]]:
    """Search skill and support gems by name or tag (e.g. 'fire', 'minion', 'projectile')."""
    return svc().call("data.gems", query=query, support=support, limit=limit)


# -- items -----------------------------------------------------------------------------------------


@tool(READ)
def list_items(include_mods: bool = True) -> list[dict[str, Any]]:
    """Equipped items by slot, including mod lines (with 'supported' = whether PoB models the mod)."""
    return svc().call("items.list", full=include_mods)


@tool(READ)
def list_item_slots() -> list[str]:
    """Valid slot names for equip_item / compare_item."""
    return svc().call("items.slots")


@tool(READ)
def compare_item(
    item_text: Annotated[str, Field(description="Item text as copied from the game (Ctrl+C) or PoB")],
    slot: Annotated[
        str | None, Field(description="Slot to compare against; default: the item's slot, for rings the best one")
    ] = None,
) -> dict[str, Any]:
    """What-if: stat changes if this item replaced the one in the slot. Does not modify the build."""
    return svc().call("stats.compare_item", text=item_text, slot=slot)


@tool(WRITE)
def equip_item(item_text: str, slot: str | None = None) -> dict[str, Any]:
    """Equip an item from its text. Defaults to the item's natural slot; a ring goes where check_item recommends."""
    return svc().call("items.equip", text=item_text, slot=slot)


@tool(WRITE)
def unequip_item(slot: str) -> bool:
    """Empty an item slot."""
    return svc().call("items.unequip", slot=slot)


@tool(READ)
def parse_item(item_text: str) -> dict[str, Any]:
    """Parse item text and report which mods PoB supports, without equipping it."""
    return svc().call("items.parse", text=item_text)


@tool(READ)
def search_uniques(query: str = "", item_type: str | None = None, limit: int = 30) -> list[dict[str, Any]]:
    """Search the unique item database by name or base (item_type e.g. 'Helmet', 'Wand')."""
    return svc().call("data.uniques", query=query, type=item_type, limit=limit)


@tool(READ)
def get_unique(name: str) -> dict[str, Any]:
    """Full item text of a unique, usable with compare_item / equip_item."""
    return svc().call("data.unique", name=name)


@tool(READ)
def search_item_bases(query: str = "", item_type: str | None = None, limit: int = 30) -> list[dict[str, Any]]:
    """Search item base types (for writing rare item text)."""
    return svc().call("data.bases", query=query, type=item_type, limit=limit)


# -- passive tree ----------------------------------------------------------------------------------


@tool(READ)
def get_passive_tree() -> dict[str, Any]:
    """Allocated passive nodes with their stats, and points used."""
    return svc().call("tree.get")


@tool(READ)
def search_passives(
    query: Annotated[str, Field(description="Text in node name or stats, e.g. 'spell damage', 'Raw Destruction'")],
    include_minor: Annotated[bool, Field(description="Include small (non-notable) nodes")] = False,
    limit: int = 25,
) -> list[dict[str, Any]]:
    """Find passive nodes. pathLength = points needed to reach an unallocated node. unread = stat lines PoB can't
    read: they are missing from every number, so judge them by their text."""
    return svc().call("tree.search", query=query, includeMinor=include_minor, limit=limit)


@tool(READ)
def compare_passives(add: NodeIds | None = None, remove: NodeIds | None = None) -> dict[str, Any]:
    """What-if: stat changes from allocating (including path) and/or removing nodes. No changes made.
    unread = stat lines PoB can't read and leaves out of the changes."""
    return svc().call("stats.compare_nodes", add=add, remove=remove)


@tool(WRITE)
def allocate_passives(
    ids: NodeIds,
    weapon_set: Annotated[
        int, Field(ge=0, le=3, description="0 normal points, 1 or 2 weapon set points (3 if the build has a third set)")
    ] = 0,
    attribute: Annotated[
        str | None,
        Field(
            description="Strength, Dexterity or Intelligence for the +5 attribute nodes on the way (default Strength)"
        ),
    ] = None,
) -> dict[str, Any]:
    """Allocate nodes, pathing through the shortest route. Unreachable ids are listed in 'failed'.
    Use the weaponSet that get_advice reports for a step."""
    return svc().call("tree.allocate", ids=ids, weaponSet=weapon_set, attribute=attribute)


@tool(WRITE)
def set_passive_choice(
    node_id: int,
    choice: Annotated[int | str, Field(description="Effect id (preferred) or name from the node's `choices`")],
) -> dict[str, Any]:
    """Pick the effect of an allocated choice passive (Bannerlord, Infernal Covenant, Lessons in War...).
    Nodes list their `choices`; the first is picked on allocation. Passives tied to the old choice are refunded."""
    return svc().set_passive_choice(node_id, choice)


@tool(REPLACE)
def convert_tree() -> dict[str, Any]:
    """Move a build saved on an older passive tree (treeVersion != latestTreeVersion) to the newest one. `conversion`
    lists passives that were removed, unlinked or changed, and jewels that came out. Undo brings the old tree back."""
    return svc().call("tree.convert")


@tool(WRITE)
def deallocate_passives(ids: NodeIds) -> dict[str, Any]:
    """Deallocate nodes and everything that depends on them."""
    return svc().call("tree.deallocate", ids=ids)


@tool(WRITE)
def import_tree_url(url: str) -> dict[str, Any]:
    """Replace the passive tree from a pathofexile2.com/game/passive-skill-tree/ link (or its code)."""
    return svc().call("tree.import_url", url=url)


@tool(READ)
def export_tree_url() -> dict[str, Any]:
    """Link to the current passive tree on the official PoE2 planner (pathofexile2.com)."""
    return svc().call("tree.export_url")


# -- configuration ---------------------------------------------------------------------------------


@tool(READ)
def list_config(
    query: Annotated[str | None, Field(description="Filter by label or variable, e.g. 'shock', 'boss'")] = None,
    include_hidden: Annotated[bool, Field(description="Include options not relevant to this build")] = False,
) -> list[dict[str, Any]]:
    """Configuration options (enemy state, buffs, conditions, charges) with current values."""
    return svc().call("config.list", query=query, all=include_hidden)


@tool(WRITE)
def set_config(
    values: Annotated[dict[str, Any], Field(description="{var: value} using 'var' names from list_config")],
) -> dict[str, Any]:
    """Change configuration options and recalculate."""
    return svc().call("config.set", values=values)


@tool(WRITE)
def set_custom_mods(
    text: Annotated[str, Field(description="One modifier per line, e.g. '+20% to Fire Resistance'")],
) -> dict[str, Any]:
    """Replace the build's custom modifiers (Config tab) to model effects PoB cannot parse elsewhere."""
    return svc().call("config.custom_mods", text=text)


# -- resources & prompts ---------------------------------------------------------------------------


@mcp.resource("pob://build/code", mime_type="text/plain")
def build_code() -> str:
    """Share code of the active build."""
    return svc().export()["code"]


@mcp.resource("pob://build/xml", mime_type="application/xml")
def build_xml() -> str:
    """Full XML of the active build."""
    return svc().export()["xml"]


# -- reference build -------------------------------------------------------------------------------

Level = Annotated[
    int | None, Field(None, ge=1, le=100, description="Character level for staged guides (default: build level)")
]


@tool(WRITE)
def load_reference_build(
    content: Annotated[str | None, Field(description="Contents of a PoE2 BuildPlanner .build file (JSON)")] = None,
    path: Annotated[str | None, Field(description="Path to a .build file readable by the server")] = None,
) -> dict[str, Any] | None:
    """Load a guide's .build file as the reference the live build is compared against."""
    if content is None and path is None:
        raise ToolError("Pass content or path")
    if content is None:
        with open(path, encoding="utf-8-sig") as f:  # noqa: PTH123
            content = f.read()
    return svc().set_reference(content)


@tool(READ)
def compare_to_reference(level: Level = None) -> dict[str, Any]:
    """Gaps vs the reference: missing/extra passives, ascendancy, skill gems and supports, gear and guide notes."""
    return svc().reference_compare(level)


@tool(READ)
def reference_impact(level: Level = None, limit: int = 20) -> dict[str, Any]:
    """Stats on the full reference tree, guide notables ranked by DPS%+EHP% per point (with paths), and
    what each extra notable you have is worth. No changes made."""
    return svc().reference_impact(level, limit)


@tool(REPLACE)
def apply_reference_tree(level: Level = None) -> dict[str, Any]:
    """Replace the passive tree with the reference tree (keeps class; attribute choices preserved).
    skipped = guide passives nothing links to the tree; undecided = choice passives whose effect the file omits."""
    return svc().apply_reference_tree(level)


@tool(READ)
def get_advice(
    metric: Annotated[str, Field(description="balanced, dps or ehp")] = "balanced", level: Level = None
) -> dict[str, Any]:
    """Where the next passive point should go (with path), which allocated point to move, and recommended vs
    current attribute node choices with reasons. Follows the reference guide when one is loaded. No changes made.
    unmeasured = nearby notables with stats PoB can't read (`lines`): tell the user, don't call them worthless."""
    return svc().advice(metric, level)


AttributeChanges = Annotated[
    list[dict[str, Any]],
    Field(description='[{"id": <attribute node id>, "attribute": "Strength" | "Dexterity" | "Intelligence"}]'),
]


@tool(WRITE)
def set_attribute_nodes(changes: AttributeChanges) -> dict[str, Any]:
    """Choose the +5 attribute on attribute nodes."""
    return svc().set_attributes(changes)


Metric = Annotated[str, Field(description="balanced, dps or ehp")]


@tool(REPLACE)
def refresh_build() -> dict[str, Any]:
    """Re-import the build from the link it was loaded from (e.g. a poe.ninja character page), keeping config."""
    return svc().refresh()


@tool(READ)
def explain_item_change(
    text: Annotated[str, Field(description="Item text, as given to check_item")],
    slot: Annotated[str, Field(description="Slot from check_item's result")],
    group: Annotated[int, Field(description="Socket group of the skill, from check_item's skills[].group")],
) -> dict[str, Any]:
    """Why does this item change one skill's damage? Returns the mod lines of the replaced item that carry its damage
    (what you lose), the new item's lines that bring some back, and the stats that moved (damage per hit by type,
    speed, crit). Line shares overlap because damage multiplies. Use after check_item shows a big loss."""
    return svc().explain_item(text, slot, group)


@tool(READ)
def gear_advice(
    slot: Annotated[str | None, Field(description="One slot (e.g. Gloves, Ring 1, Jewel 26196); omit for all")] = None,
    metric: Metric = "balanced",
    league: Annotated[str | None, Field(description="Trade league for search links")] = None,
) -> Any:
    """Per slot: what the item and each mod is worth (dead mods flagged), what to look for on a replacement,
    upgrade headroom and a weighted trade-site search URL. All slots are sorted by headroom (best upgrade first)."""
    return svc().gear_slot(slot, metric, league) if slot else svc().gear_overview(metric, league)


@tool(READ)
def shopping_advice(
    metric: Metric = "balanced",
    league: Annotated[str | None, Field(description="Trade league (default: the build's or current league)")] = None,
    max_price: Annotated[float | None, Field(description="Budget in divine orbs")] = None,
) -> dict[str, Any]:
    """Uniques that would help this build most per slot, measured in PoB, with poe.ninja prices and trade links."""
    return svc().gear_uniques(metric, league, max_price)


@tool(READ)
def best_in_shop(
    metric: Metric = "balanced",
    league: Annotated[str | None, Field(description="Trade league (default: the build's or current league)")] = None,
    max_price: Annotated[float | None, Field(description="Budget in divine orbs")] = None,
    slots: Annotated[int, Field(description="How many slots to search (most headroom first)", ge=1, le=10)] = 5,
    buy_now: Annotated[bool, Field(description="Only instant-buyout listings (no whispering the seller)")] = False,
) -> dict[str, Any]:
    """Real, currently listed trade items (rares too) that are upgrades: searches the trade site for the slots with
    most headroom, runs every listing through check_item and returns the best buys with seller details.
    Slow (~15-60s, rate limited)."""
    return svc().best_in_shop(metric, league, max_price, slots, buy_now=buy_now)


@tool(READ)
def shop_search(
    slot: Annotated[str | None, Field(description="Slot to search (e.g. Gloves, Ring 1, Jewel 26196)")] = None,
    unique: Annotated[str | None, Field(description="A unique's name to search instead of a slot")] = None,
    base_name: Annotated[str | None, Field(description="Base type of that unique")] = None,
    metric: Metric = "balanced",
    league: Annotated[str | None, Field(description="Trade league (default: the build's or current league)")] = None,
    max_price: Annotated[float | None, Field(description="Budget in divine orbs")] = None,
    buy_now: Annotated[bool, Field(description="Only instant-buyout listings")] = False,
) -> dict[str, Any]:
    """Live trade listings for one slot or unique, each measured in the build (verdict, DPS/EHP change, price,
    seller). Upgrades first. Run check_item on the item text before recommending a purchase."""
    uniq = {"name": unique, "baseName": base_name} if unique else None
    return svc().shop_search(slot, None, uniq, metric, league, max_price, buy_now)


@tool(READ)
def socket_advice(
    metric: Metric = "balanced",
    slot: Annotated[str | None, Field(description="One slot (e.g. Body Armour); omit for all socketed items")] = None,
    optimize: Annotated[bool, Field(description="Also build a combined swap plan (slower, ~15s)")] = False,
) -> dict[str, Any]:
    """Runes, soul cores and idols: each socketed augment's worth, the best legal replacements per socket (corruption,
    level, per-item and character-wide limits such as Ancient Augment checked) and, with optimize, a combined plan of
    swaps re-measured after each one. Lines PoB doesn't model are flagged 'unmodelled'."""
    res = svc().socket_advice(metric, slot)
    if optimize:
        res = {**res, "plan": svc().socket_plan(metric)}
    return res


@tool(READ)
def compare_with_build(
    source: Annotated[
        str | None,
        Field(
            description="Share code, link (pobb.in, poe.ninja character page, ...) or XML; omit to reuse the loaded one"
        ),
    ] = None,
) -> dict[str, Any]:
    """Compare the live build with another (e.g. a top ladder character): DPS/EHP and stats side by side, items per
    slot, skills and supports, notables only one has, config differences. The live build is not changed."""
    if source:
        return svc().set_compare(source)
    data = svc().compare()
    if data is None:
        raise ValueError("Pass source: no build loaded for comparison yet")
    return data


@tool(WRITE)
def copy_from_compared_build(
    what: Annotated[Literal["tree", "item", "config"], Field(description="What to copy into the live build")],
    slot: Annotated[str | None, Field(description="Item slot, for what='item'")] = None,
) -> dict[str, Any]:
    """Copy the compared build's passive tree, its config, or its item in one slot into the live build (undoable)."""
    return svc().copy_from_compare(what, slot)


@tool(READ)
def library(
    topic: Annotated[
        str | None, Field(description="Topic from the index, e.g. 04-skills-and-gems; omit for the index")
    ] = None,
) -> dict[str, Any]:
    """PoE2 game knowledge PoB doesn't carry: passive points per level, gem tiers by level, Spirit, caps, keystones,
    runes and augments, and guard rails for judging a change. Read 07-advising-builds and 16-evaluating-changes
    before giving build advice."""
    return game_library.read(topic) if topic else game_library.index()


@tool(READ)
def castles(
    faction: Annotated[str | None, Field(description="Ezomyte, Maraketh or Karui")] = None,
    account: Annotated[str | None, Field(description="Holder account, 'Name#1234' or 'Name'")] = None,
    frontline_only: Annotated[bool, Field(description="Only castles next to another faction's")] = False,
    flagged_only: Annotated[bool, Field(description="Only castles with flags (blood moon, under attack)")] = False,
    sort: Annotated[
        Literal["contested", "weakest", "strongest", "commanders", "recent", "oldest", "index"],
        Field(description="contested: most enemy neighbours first; recent: newest captures first"),
    ] = "contested",
    limit: Annotated[int, Field(ge=1, le=120)] = 20,
    league: Annotated[str | None, Field(description="Default: the current challenge league")] = None,
) -> dict[str, Any]:
    """Live Conquerors of Wraeclast castle war (GGG's castles API, ~3 min fresh): per-faction totals, castles with
    holder, faction, relative strength, commanders, neighbours and flags, and each faction castle's boss and monsters
    from PoB's data (level 80) for setting up the enemy in list_config / set_config."""
    return svc().castles(league, faction, account, frontline_only, flagged_only, sort, limit)


@tool(READ)
def suggest_unique_jewels(
    metric: Metric = "balanced",
    slot: Annotated[str | None, Field(description="One jewel socket (e.g. Jewel 26196); omit for all")] = None,
    league: Annotated[str | None, Field(description="Trade league for prices and links")] = None,
) -> dict[str, Any]:
    """Best unique jewels for each allocated jewel socket, every current variant tried (which skill, which god, ring
    size...) and measured in place, so radius jewels count the nodes around that socket. With poe.ninja prices.
    Also returns 'plan' (jewels picked one after another, re-measured after each: use this, not the per-socket lists,
    to decide what to buy), 'worn' (Limited-to-1 uniques already worn are not suggested again) and 'itemSockets'
    (sockets an item creates, e.g. via Cadigan's Epiphany: rare or magic jewels only, never uniques)."""
    return svc().unique_jewels(metric, slot, league)


@tool(READ)
def reforge_advice(
    slot: Annotated[str | None, Field(description="Gear or jewel slot. Omit for every worn rare")] = None,
    metric: Metric = "balanced",
    item_text: Annotated[str | None, Field(description="Analyse this pasted item instead (slot optional)")] = None,
    league: Annotated[str | None, Field(description="Trade league for material prices")] = None,
) -> Any:
    """Which modifiers of a rare to replace by reforging (Forgemarks, new in 1.0) and with which material: what each
    modifier is worth now, the average gain and odds of a better one, best outcomes and material prices. A reforge
    marks ONE modifier (any prefix or suffix; a hybrid counts as one) and turns it into a random, permanent one, and an
    item can be reforged only once. `recommended` holds that one modifier, `alternatives` the next best. Odds assume
    every tier is equally likely (PoB has no weights), so real ones are usually lower. `recycle` is the older
    three-rares-into-one Forgemaster's Bench."""
    if not slot and not item_text:
        return svc().reforge_overview(metric, league)
    return svc().reforge_advice(slot, metric, item_text, league)


@tool(READ)
def design_rare(
    slot: Annotated[str, Field(description="Gear slot, e.g. Ring 1, Gloves, Body Armour")],
    metric: Metric = "balanced",
    item_level: Annotated[int, Field(ge=1, le=100, description="Item level that limits mod tiers")] = 82,
    league: Annotated[str | None, Field(description="Trade league for the search link")] = None,
) -> dict[str, Any]:
    """Design the best rare for a slot from the real mod pool: keeps the slot's base, sockets, runes and implicits,
    picks up to 3 prefixes and 3 suffixes, each measured in this build. Returns the item text (check_item or
    equip_item can use it), each mod's gain, and a trade search for items like it. Rolls are top-of-range."""
    return svc().design_rare(slot, metric, item_level, league)


@tool(READ)
def build_check() -> dict[str, Any]:
    """Health check: what is wrong with the build, worst first (uncapped resistances, unspent points, few supports,
    unmet requirements, Spirit, empty slots, sustain...), each with a fix. Start reviews and advice here."""
    return svc().build_check()


@tool(READ)
def gem_advice(metric: Metric = "balanced") -> dict[str, Any]:
    """Skill gem advice: worth of each support, best replacement for the weakest support per skill (regular and
    lineage), gem level/quality upgrades ranked by gain, and setup problems (disabled, duplicate, harmful)."""
    return svc().gems_advice(metric)


@tool(WRITE)
def set_gem(
    group: Annotated[int, Field(description="Socket group number (from list_skills)")],
    index: Annotated[int, Field(description="Gem position in the group, 1-based")],
    name: Annotated[str | None, Field(description="Replace with this gem")] = None,
    level: int | None = None,
    quality: int | None = None,
    enabled: bool | None = None,
) -> dict[str, Any]:
    """Change one gem: swap it, or set its level, quality or enabled state."""
    return svc().set_gem(group, index, name=name, level=level, quality=quality, enabled=enabled)


@tool(READ)
def check_item(
    text: Annotated[str, Field(description="Item text copied from the game (Ctrl+C) or trade site")],
    slot: Annotated[str | None, Field(description="Slot to test (default: wherever it does best)")] = None,
) -> dict[str, Any]:
    """Check before you buy: upgrade/sidegrade/downgrade verdict with reasons, each damage skill's DPS counting
    totems, Spirit and totems before/after, defences and attribute requirements. Use before any purchase advice.
    Rings are checked in every ring slot: `advice` says which ring to replace, if any, `slots` has each result."""
    return svc().check_item(text, slot)


@tool(READ)
def get_budget() -> dict[str, Any]:
    """Spirit total, what reserves it, free Spirit, totems affordable vs the totem cap, main-skill DPS across totems."""
    return svc().budget()


@mcp.prompt()
def optimize_to_reference(code: str) -> str:
    """Plan how to move a character toward a loaded reference guide."""
    return (
        f"Load this build with load_build:\n\n{code}\n\n"
        "A reference guide is loaded (load_reference_build). Call compare_to_reference and reference_impact. "
        "Report: ascendancy/skill/support gaps, gear gaps with the guide's stat priorities, and a passive plan "
        "ordered by gain per point (use the paths given), plus which extra nodes are cheapest to refund. "
        "Quantify with the measured deltas. Ask before applying anything."
    )


@mcp.prompt()
def analyze_build(code: str) -> str:
    """Review a build: strengths, weaknesses and prioritised upgrades."""
    return (
        f"Load this Path of Building 2 build with load_build, then call get_build_overview.\n\n{code}\n\n"
        "Review offence and defence (resistances, max hit taken, EHP, recovery). Identify the top 5 "
        "weaknesses, and for each propose a concrete change. Validate every proposal with compare_item "
        "or compare_passives and report the measured deltas. Do not apply changes."
    )


@mcp.prompt()
def optimize_passives(goal: str = "more DPS without losing life", points: int = 5) -> str:
    """Find the best passive nodes for a goal within a point budget."""
    return (
        f"Goal: {goal}. Budget: {points} passive points.\n"
        "Use search_passives to find candidate notables, compare_passives to measure each (note pathLength), "
        "rank by gain per point, and present a plan. Ask before calling allocate_passives."
    )


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="PoB-Enhanced MCP server")
    parser.add_argument("--http", action="store_true", help="Serve streamable HTTP instead of stdio")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--eager", action="store_true", help="Start the PoB engine immediately")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(levelname)s %(name)s: %(message)s")
    if args.eager:
        svc().engine.start()
    if args.http:
        mcp.run(transport="streamable-http", host=args.host, port=args.port)
    else:
        mcp.run()


if __name__ == "__main__":
    main()
