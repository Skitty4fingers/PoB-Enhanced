"""REST endpoints. Sync handlers run in FastAPI's threadpool; the engine serialises calls."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from pob2 import mcp_server, workspaces
from pob2.engine import find_repo_root
from pob2.version import build_info

router = APIRouter()


def svc():  # noqa: ANN201 - shared with the MCP server so both see the same build (per workspace)
    return mcp_server.svc()


# -- models ----------------------------------------------------------------------------------------


class NewBuild(BaseModel):
    className: str | None = None
    ascendancy: str | None = None
    level: int | None = Field(None, ge=1, le=100)


class ImportBuild(BaseModel):
    source: str = Field(description="Share code, pobb.in/pastebin/poe.ninja link, or XML")


class PageGem(BaseModel):
    name: str = Field(max_length=80)
    level: int | None = Field(None, ge=1, le=40)


class PageWeapon(BaseModel):
    set: int = Field(1, ge=1, le=3)
    text: str = Field(max_length=5000)


class PageReward(BaseModel):
    id: int
    status: str = Field(max_length=20, description="earned, missing or upcoming")
    title: str = Field("", max_length=200)
    text: str = Field("", max_length=1000)


class ImportPage(BaseModel):
    link: str = Field(max_length=500, description="The poe.ninja character page the code was copied from")
    code: str = Field(max_length=1_000_000, description="Its 'Import Code for Path of Building'")
    skills: list[list[PageGem]] = Field(default_factory=list, max_length=40)
    weapons: list[PageWeapon] = Field(default_factory=list, max_length=8)
    quests: list[PageReward] | None = Field(None, max_length=60, description="The page's quest rewards")


class Character(BaseModel):
    level: int | None = Field(None, ge=1, le=100)
    className: str | None = None
    ascendancy: str | None = None


class AddSkill(BaseModel):
    gems: list[str]
    label: str | None = None
    makeMain: bool = True


class SkillMain(BaseModel):
    skill: int | None = None


class SkillEnabled(BaseModel):
    enabled: bool


class ItemText(BaseModel):
    text: str
    slot: str | None = None


class NodeIds(BaseModel):
    ids: list[int]


class NodeAllocation(NodeIds):
    weapon_set: int = Field(0, ge=0, le=3)
    # What +5 attribute nodes on the way become; PoB's default is Strength.
    attribute: str | None = None


class NodeCompare(BaseModel):
    add: list[int] | None = None
    remove: list[int] | None = None


class TreeUrl(BaseModel):
    url: str = Field(description="pathofexile2.com/game/passive-skill-tree/ link or its code")


class ConfigValues(BaseModel):
    values: dict[str, Any]


class CustomMods(BaseModel):
    text: str


class AttributeChange(BaseModel):
    id: int
    attribute: Literal["Strength", "Dexterity", "Intelligence"]


class AttributeChanges(BaseModel):
    changes: list[AttributeChange]


class GemChange(BaseModel):
    name: str | None = None
    level: int | None = Field(None, ge=1, le=40)
    quality: int | None = Field(None, ge=0, le=40)
    enabled: bool | None = None


class ItemCheck(BaseModel):
    text: str = Field(description="Item text copied from the game (Ctrl+C)")
    slot: str | None = Field(None, description="Slot to test in (default: where it does best)")


class ItemExplain(BaseModel):
    text: str = Field(description="Item text, as for the check")
    slot: str = Field(description="Slot the check chose (check.slot)")
    group: int = Field(description="Socket group of the skill to explain (skills[].group)")


class ShopSearch(BaseModel):
    slot: str | None = Field(None, description="Slot to search for (uses its weighted trade query)")
    query: dict[str, Any] | None = Field(None, description="A weighted trade query, e.g. from the rare designer")
    unique: dict[str, str | None] | None = Field(None, description="{name, baseName} of a unique to search for")
    metric: Literal["balanced", "dps", "ehp"] = "balanced"
    league: str | None = None
    maxPrice: float | None = Field(None, ge=0)  # noqa: N815 - JSON field name
    buyNow: bool = False  # noqa: N815
    limit: int = Field(10, ge=1, le=20)


class ReferenceUpload(BaseModel):
    content: str = Field(description="Contents of a PoE2 BuildPlanner .build file (JSON)")


# -- build -----------------------------------------------------------------------------------------


@router.get("/health")
def health() -> dict[str, Any]:
    # Doesn't touch a workspace, so the container healthcheck never starts or keeps a worker alive.
    reg = workspaces.registry
    return {"ok": True, "workspaces": len(reg.names()), "workers": reg.workers(), **build_info(find_repo_root())}


@router.get("/version")
def version() -> dict[str, Any]:
    """Package version, git commit and build time: compare the commit with `git rev-parse --short=9 HEAD`."""
    return build_info(find_repo_root())


class WorkspaceNames(BaseModel):
    names: list[str] = Field(max_length=20)


@router.post("/workspaces/summary")
def workspace_summaries(body: WorkspaceNames) -> list[dict[str, Any]]:
    """The character in each named workspace. There is no list of all workspaces: a name is what gives access to one."""
    version = svc().info().get("latestTreeVersion")
    return [{**workspaces.registry.summary(name), "latestTreeVersion": version} for name in body.names]


@router.get("/workspace")
def workspace() -> dict[str, Any]:
    """The workspace this request is for (from the X-PoB-Workspace header or ?w=)."""
    return {"name": workspaces.current_workspace.get()}


@router.get("/revision")
def revision() -> dict[str, int]:
    return {"revision": svc().revision}


@router.get("/build")
def overview() -> dict[str, Any]:
    s = svc()
    return {**s.overview(), "revision": s.revision}


@router.post("/build/new")
def new_build(body: NewBuild) -> dict[str, Any]:
    return svc().new_build(body.className, body.ascendancy, body.level)


class Label(BaseModel):
    label: str = Field("Checkpoint", max_length=120)


class SaveAs(BaseModel):
    name: str | None = Field(None, max_length=120)


class CompareSource(BaseModel):
    source: str = Field(description="Share code, link or XML of the build to compare against")


class CompareCopy(BaseModel):
    what: Literal["tree", "item", "config"]
    slot: str | None = None


@router.get("/compare")
def compare() -> Any:
    return svc().compare()


@router.put("/compare")
def set_compare(body: CompareSource) -> Any:
    return svc().set_compare(body.source)


@router.delete("/compare")
def clear_compare() -> Any:
    svc().clear_compare()
    return {"cleared": True}


@router.post("/compare/copy")
def copy_from_compare(body: CompareCopy) -> Any:
    return svc().copy_from_compare(body.what, body.slot)


@router.get("/art")
def item_art(league: str | None = None) -> Any:
    return svc().item_art(league)


@router.get("/gear/jewels")
def unique_jewels(
    metric: Literal["balanced", "dps", "ehp"] = "balanced", slot: str | None = None, league: str | None = None
) -> Any:
    return svc().unique_jewels(metric, slot, league)


@router.get("/designer")
def design_rare(
    slot: str,
    metric: Literal["balanced", "dps", "ehp"] = "balanced",
    itemLevel: int = Query(82, ge=1, le=100),  # noqa: N803 - query parameter name
    league: str | None = None,
) -> Any:
    return svc().design_rare(slot, metric, itemLevel, league)


class ReforgeItem(BaseModel):
    slot: str | None = Field(None, description="Omit to use the slot the item fits")
    text: str = Field(description="Full item text (Ctrl+C in game)")
    metric: Literal["balanced", "dps", "ehp"] = "balanced"


class ReforgeApply(BaseModel):
    slot: str
    changes: list[dict[str, Any]] = Field(description="[{indexes: [line numbers], id: new modifier, range: 0-1}]")


@router.get("/reforge")
def reforge_advice(
    slot: str | None = None, metric: Literal["balanced", "dps", "ehp"] = "balanced", league: str | None = None
) -> Any:
    """Which modifiers to replace at the Reforging Bench: one slot in full, or every worn rare."""
    service = svc()
    return service.reforge_advice(slot, metric, None, league) if slot else service.reforge_overview(metric, league)


@router.post("/reforge/item")
def reforge_item(body: ReforgeItem) -> Any:
    """The same advice for a pasted item that isn't worn."""
    return svc().reforge_advice(body.slot, body.metric, body.text)


@router.post("/reforge/apply")
def reforge_apply(body: ReforgeApply) -> Any:
    """Put a reforge outcome on the worn item, to see what it would do."""
    return svc().call("reforge.apply", slot=body.slot, changes=body.changes)


@router.get("/check")
def build_check() -> Any:
    return svc().build_check()


@router.get("/history")
def history() -> Any:
    return svc().history()


@router.post("/history/undo")
def undo() -> Any:
    return svc().undo()


@router.post("/history/redo")
def redo() -> Any:
    return svc().redo()


@router.post("/history/checkpoint")
def checkpoint(body: Label) -> Any:
    return svc().checkpoint(body.label)


@router.post("/history/{entry_id}/restore")
def restore_history(entry_id: int) -> Any:
    return svc().restore_history(entry_id)


@router.get("/builds")
def saved_builds() -> Any:
    return svc().saved_builds()


@router.post("/builds")
def save_build(body: SaveAs) -> Any:
    return svc().save_build(body.name)


@router.post("/builds/{build_id}/open")
def open_saved_build(build_id: str) -> Any:
    return svc().open_saved_build(build_id)


@router.delete("/builds/{build_id}")
def delete_saved_build(build_id: str) -> Any:
    svc().delete_saved_build(build_id)
    return {"deleted": build_id}


@router.post("/build/import")
def import_build(body: ImportBuild) -> dict[str, Any]:
    return svc().load(body.source)


@router.post("/build/import-page")
def import_page(body: ImportPage) -> dict[str, Any]:
    """A poe.ninja character sent by the import button in the user's browser."""
    data = body.model_dump()
    return svc().import_page(data["link"], data["code"], data["skills"], data["weapons"], data["quests"])


@router.get("/build/export")
def export_build() -> dict[str, str]:
    return svc().export()


@router.post("/build/character")
def character(body: Character) -> dict[str, Any]:
    return svc().set_character(body.level, body.className, body.ascendancy)


@router.get("/classes")
def classes() -> Any:
    return svc().call("data.classes")


# -- stats -----------------------------------------------------------------------------------------


@router.get("/stats")
def stats(keys: list[str] | None = Query(None)) -> Any:
    return svc().call("stats.get", keys=keys)


@router.get("/stats/summary")
def stat_summary() -> Any:
    return svc().call("stats.summary")


# -- skills ----------------------------------------------------------------------------------------


@router.get("/skills")
def skills() -> Any:
    return svc().call("skills.list")


@router.post("/skills")
def add_skill(body: AddSkill) -> Any:
    return svc().call("skills.add", gems=body.gems, label=body.label, makeMain=body.makeMain)


@router.post("/skills/{group}/main")
def set_main(group: int, body: SkillMain) -> Any:
    return svc().call("skills.set_main", group=group, skill=body.skill)


@router.patch("/skills/{group}")
def set_enabled(group: int, body: SkillEnabled) -> Any:
    return svc().call("skills.set_enabled", group=group, enabled=body.enabled)


@router.delete("/skills/{group}")
def remove_skill(group: int) -> Any:
    return svc().call("skills.remove", group=group)


# -- items -----------------------------------------------------------------------------------------


@router.get("/items")
def items(includeEmpty: bool = False) -> Any:
    return svc().call("items.list", includeEmpty=includeEmpty)


@router.get("/items/slots")
def item_slots() -> Any:
    return svc().call("items.slots")


@router.post("/items/equip")
def equip(body: ItemText) -> Any:
    return svc().call("items.equip", text=body.text, slot=body.slot)


@router.post("/items/compare")
def compare_item(body: ItemText) -> Any:
    return svc().call("stats.compare_item", text=body.text, slot=body.slot)


@router.post("/items/parse")
def parse_item(body: ItemText) -> Any:
    return svc().call("items.parse", text=body.text)


@router.delete("/items/{slot}")
def unequip(slot: str) -> Any:
    return svc().call("items.unequip", slot=slot)


# -- tree ------------------------------------------------------------------------------------------


@router.get("/tree")
def tree() -> Any:
    return svc().call("tree.get")


@router.get("/tree/layout")
def tree_layout() -> Any:
    return svc().tree_layout()


@router.get("/tree/search")
def tree_search(q: str, minor: bool = False, limit: int = 25) -> Any:
    return svc().call("tree.search", query=q, includeMinor=minor, limit=limit)


@router.get("/tree/node/{node_id}")
def tree_node(node_id: int) -> Any:
    return svc().call("tree.node", id=node_id)


@router.post("/tree/allocate")
def allocate(body: NodeAllocation) -> Any:
    return svc().call("tree.allocate", ids=body.ids, weaponSet=body.weapon_set, attribute=body.attribute)


@router.post("/tree/attribute-path")
def attribute_path(body: NodeIds) -> Any:
    """The attribute nodes allocating these would take, so the player can say which attribute they took."""
    return svc().call("tree.attribute_path", ids=body.ids)


@router.post("/tree/deallocate")
def deallocate(body: NodeIds) -> Any:
    return svc().call("tree.deallocate", ids=body.ids)


@router.post("/tree/compare")
def compare_nodes(body: NodeCompare) -> Any:
    return svc().call("stats.compare_nodes", add=body.add, remove=body.remove)


@router.post("/tree/reset")
def reset_tree() -> Any:
    return svc().call("tree.reset")


@router.post("/tree/convert")
def convert_tree() -> Any:
    """Move the build to the newest passive tree; `conversion` lists what was lost or changed."""
    return svc().call("tree.convert")


@router.post("/tree/import-url")
def import_tree(body: TreeUrl) -> Any:
    return svc().call("tree.import_url", url=body.url)


@router.get("/tree/export-url")
def export_tree() -> Any:
    return svc().call("tree.export_url")


# -- config ----------------------------------------------------------------------------------------


@router.get("/config")
def config(q: str | None = None, all: bool = False) -> Any:  # noqa: A002
    return svc().call("config.list", query=q, all=all)


@router.patch("/config")
def set_config(body: ConfigValues) -> Any:
    return svc().call("config.set", values=body.values)


@router.get("/config/custom-mods")
def get_custom_mods() -> Any:
    return svc().call("config.custom_mods")


@router.put("/config/custom-mods")
def put_custom_mods(body: CustomMods) -> Any:
    return svc().call("config.custom_mods", text=body.text)


class PassiveChoice(BaseModel):
    id: int
    choice: int | str = Field(description="Effect id (from the node's `choices`) or its name")


@router.post("/tree/choice")
def set_passive_choice(body: PassiveChoice) -> Any:
    return svc().set_passive_choice(body.id, body.choice)


@router.post("/tree/attributes")
def set_attributes(body: AttributeChanges) -> Any:
    return svc().set_attributes([c.model_dump() for c in body.changes])


class PointsOwned(BaseModel):
    passive: int | None = Field(None, ge=0, le=200)
    ascendancy: int | None = Field(None, ge=0, le=8)
    clear: bool = False


@router.get("/tree/points")
def tree_points() -> Any:
    return svc().call("points.get")


@router.put("/tree/points")
def set_tree_points(body: PointsOwned) -> Any:
    return svc().set_points(body.passive, body.ascendancy, body.clear)


@router.get("/advisor")
def advisor(
    metric: Literal["balanced", "dps", "ehp"] = "balanced",
    level: int | None = Query(None, ge=1, le=100),
    limit: int = Query(10, ge=1, le=50),
) -> Any:
    return svc().advice(metric, level, limit)


@router.get("/build/source")
def build_source() -> Any:
    return svc().source_info()


@router.post("/build/refresh")
def refresh_build() -> Any:
    return svc().refresh()


@router.post("/skills/{group}/gems/{index}")
def set_gem(group: int, index: int, body: GemChange) -> Any:
    return svc().set_gem(group, index, **body.model_dump(exclude_none=True))


@router.get("/gems/advice")
def gems_advice(metric: Literal["balanced", "dps", "ehp"] = "balanced") -> Any:
    return svc().gems_advice(metric)


@router.get("/gear/slots")
def gear_slots() -> Any:
    return svc().gear_slots()


@router.get("/gear/slot")
def gear_slot(
    slot: str,
    metric: Literal["balanced", "dps", "ehp"] = "balanced",
    league: str | None = None,
    maxPrice: float | None = Query(None, gt=0),  # noqa: N803
) -> Any:
    return svc().gear_slot(slot, metric, league, maxPrice)


@router.get("/sockets")
def sockets(
    metric: Literal["balanced", "dps", "ehp"] = "balanced", slot: str | None = None, limit: int = Query(5, ge=1, le=50)
) -> Any:
    return svc().socket_advice(metric, slot, limit)


@router.get("/sockets/plan")
def sockets_plan(
    metric: Literal["balanced", "dps", "ehp"] = "balanced",
    maxSwaps: int = Query(8, ge=1, le=20),  # noqa: N803 - query parameter name
    minGain: float = Query(0.5, ge=0),  # noqa: N803
    keepUnmodelled: bool = True,  # noqa: N803
) -> Any:
    return svc().socket_plan(metric, maxSwaps, minGain, keepUnmodelled)


@router.get("/gear/uniques")
def gear_uniques(
    metric: Literal["balanced", "dps", "ehp"] = "balanced",
    league: str | None = None,
    maxPrice: float | None = Query(None, ge=0),  # noqa: N803 - query parameter name
) -> Any:
    return svc().gear_uniques(metric, league, maxPrice)


@router.get("/gear/best-in-shop")
def best_in_shop(
    metric: Literal["balanced", "dps", "ehp"] = "balanced",
    league: str | None = None,
    maxPrice: float | None = Query(None, ge=0),  # noqa: N803 - query parameter name
    slots: int = Query(5, ge=1, le=10),
    buyNow: bool = False,  # noqa: N803
) -> Any:
    return svc().best_in_shop(metric, league, maxPrice, slots, buy_now=buyNow)


@router.post("/gear/shop")
def gear_shop(body: ShopSearch) -> Any:
    """Live trade listings for a slot, weighted query or unique, each measured in the build."""
    return svc().shop_search(
        body.slot, body.query, body.unique, body.metric, body.league, body.maxPrice, body.buyNow, body.limit
    )


@router.get("/market/leagues")
def market_leagues() -> Any:
    from pob2 import market

    return {"leagues": market.leagues(), "default": svc().league()}


@router.get("/castles")
def castle_war(league: str | None = None) -> Any:
    """Every castle of the Conquerors war for the War tab, with the faction castle areas from PoB's data."""
    return svc().castles(league, sort="index", limit=1000)


@router.get("/castles/art/{name}")
def castle_art(name: str) -> Any:
    """Castle art installed in the data folder (see castles.ART_DIR); 404 when it isn't there."""
    from fastapi.responses import FileResponse, JSONResponse

    from pob2 import castles

    path = castles.art_path(name)
    if path is None:
        return JSONResponse({"error": f"No castle art {name!r}", "code": "not_found"}, status_code=404)
    return FileResponse(path, media_type="image/webp", headers={"Cache-Control": "public, max-age=86400"})


@router.get("/budget")
def budget() -> Any:
    return svc().budget()


@router.post("/items/check")
def check_item(body: ItemCheck) -> Any:
    # The text rides along so the UI can ask "why?" about a skill row without keeping its own copy.
    return {**svc().check_item(body.text, body.slot), "itemText": body.text}


@router.post("/items/explain")
def explain_item(body: ItemExplain) -> Any:
    return svc().explain_item(body.text, body.slot, body.group)


# -- reference build -------------------------------------------------------------------------------


@router.get("/reference")
def reference() -> Any:
    return svc().reference_summary()


@router.put("/reference")
def set_reference(body: ReferenceUpload) -> Any:
    return svc().set_reference(body.content)


@router.delete("/reference")
def clear_reference() -> Any:
    svc().clear_reference()
    return {"ok": True}


@router.get("/reference/compare")
def reference_compare(level: int | None = Query(None, ge=1, le=100)) -> Any:
    return svc().reference_compare(level)


@router.get("/reference/impact")
def reference_impact(level: int | None = Query(None, ge=1, le=100), limit: int = Query(40, ge=1, le=200)) -> Any:
    return svc().reference_impact(level, limit)


@router.post("/reference/apply-tree")
def apply_reference_tree(level: int | None = Query(None, ge=1, le=100)) -> Any:
    return svc().apply_reference_tree(level)


# -- data ------------------------------------------------------------------------------------------


@router.get("/data/gems")
def gems(q: str = "", support: bool | None = None, limit: int = 30) -> Any:
    return svc().call("data.gems", query=q, support=support, limit=limit)


@router.get("/data/uniques")
def uniques(q: str = "", type: str | None = None, limit: int = 30) -> Any:  # noqa: A002
    return svc().call("data.uniques", query=q, type=type, limit=limit)


@router.get("/data/uniques/{name}")
def unique(name: str) -> Any:
    return svc().call("data.unique", name=name)


@router.get("/power/nodes")
def power_nodes() -> Any:
    return svc().node_power()


@router.get("/power/stats")
def power_stats() -> Any:
    return svc().stat_value()


CalcsMode = Literal["UNBUFFED", "BUFFED", "COMBAT", "EFFECTIVE"]


@router.get("/calcs")
def calcs(mode: CalcsMode | None = None, minion: bool = False) -> Any:
    return svc().calcs_sections(mode, minion)


@router.get("/calcs/breakdown")
def calcs_breakdown(ref: str, mode: CalcsMode | None = None, minion: bool = False) -> Any:
    return svc().calcs_breakdown(ref, mode, minion)


@router.get("/craft/mods")
def craft_mods(base: str, itemLevel: int = Query(82, ge=1, le=100)) -> Any:  # noqa: N803
    return svc().craft_mods(base, itemLevel)


@router.get("/since-import")
def since_import() -> Any:
    return svc().since_import()


@router.get("/data/bases")
def bases(q: str = "", type: str | None = None, limit: int = 30) -> Any:  # noqa: A002
    return svc().call("data.bases", query=q, type=type, limit=limit)
