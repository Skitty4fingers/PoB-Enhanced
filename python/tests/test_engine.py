"""Integration tests against the real PoB engine (LuaJIT worker)."""

import base64
import json
import re

import pytest

from pob2 import codec, quests
from pob2.engine import EngineError

pytestmark = pytest.mark.engine

WAND = """Rarity: Rare
Test Wand
Attuned Wand
--------
Item Level: 80
--------
+80 to maximum Life
50% increased Spell Damage"""


@pytest.fixture
def witch(service):
    service.new_build("Witch", "Infernalist", 90)
    service.call("skills.add", gems=["Fireball"])
    return service


def test_engine_loads_upstream_fixes(service):
    patched = service.call("worker.ping")["patched"]
    assert {"Modules/CalcOffence.lua", "Modules/CalcSetup.lua", "Classes/TradeQuery.lua"} <= set(patched)


def test_unique_jewels_without_sockets(witch):
    # A full search tries every unique jewel and variant (about a minute); a build without sockets returns at once.
    assert witch.unique_jewels()["sockets"] == []


def test_design_rare_keeps_the_base_and_helps(witch):
    witch.call("items.equip", text=WAND)
    design = witch.design_rare("Weapon 1")
    assert design["base"] == "Attuned Wand" and design["replaces"] == "Test Wand, Attuned Wand"
    assert 1 <= len(design["mods"]) <= 6 and design["gain"]["dpsPercent"] > 0
    assert sum(m["type"] == "Prefix" for m in design["mods"]) <= 3
    assert design["text"].startswith("Rarity: RARE") and "Attuned Wand" in design["text"]
    assert witch.check_item(design["text"], "Weapon 1")["verdict"] == "upgrade"


def test_compare_with_another_build(witch):
    witch.call("items.equip", text=WAND)
    other = witch.export()["code"]  # same build plus a few changes, below
    witch.call("build.set_level", level=60)
    witch.call("skills.add", gems=["Frostbolt"], makeMain=False)
    witch.call("items.unequip", slot="Weapon 1")
    before = witch.info()
    data = witch.set_compare(other)
    assert witch.info() == before  # the live build is untouched
    assert data["mine"]["level"] == 60 and data["theirs"]["level"] == 90
    dps = next(s for s in data["stats"] if s["key"] == "DPS")
    assert dps["theirsBetter"] is True  # they hold the wand
    weapon = next(r for r in data["items"] if r["slot"] == "Weapon 1")
    assert weapon["mine"] is None and weapon["theirs"] == "Test Wand, Attuned Wand"
    assert any(s["skill"] == "Frostbolt" and s["inMine"] and not s["inTheirs"] for s in data["skills"])
    witch.copy_from_compare("item", "Weapon 1")
    assert witch.call("items.list")[0]["item"]["name"] == "Test Wand, Attuned Wand"
    witch.clear_compare()
    assert witch.compare() is None


def test_build_check(witch):
    check = witch.build_check()
    areas = {f["area"] for f in check["findings"]}
    # A fresh level 90 witch: points unspent, resistances negative, gear empty.
    assert {"passive points", "resistances", "gear"} <= areas
    assert check["findings"][0]["severity"] == "high" and check["counts"]["high"] >= 3
    unspent = next(f for f in check["findings"] if f["area"] == "passive points")
    assert unspent["tab"] == "tree" and "unspent" in unspent["message"]
    # Upgrades findings name their section: a bare "upgrades" link does nothing from Build check.
    assert all(f["tab"] != "upgrades" for f in check["findings"])
    resist = next(f for f in check["findings"] if f["area"] == "resistances")
    assert resist["tab"] == "upgrades/gear"


def test_undo_redo_and_checkpoints(service):
    service.new_build("Witch", "Infernalist", 90)
    service.call("skills.add", gems=["Fireball"])
    level = service.info()["level"]
    service.call("build.set_level", level=40)
    assert service.history()["undo"][0]["label"] == "Change level"
    service.undo()
    assert service.info()["level"] == level and service.history()["redo"][0]["label"] == "Change level"
    service.redo()
    assert service.info()["level"] == 40
    # A checkpoint, two changes, then straight back to the checkpoint.
    cp = service.checkpoint("before experiments")["undo"][0]
    service.call("build.set_level", level=10)
    service.call("skills.remove", group=1)
    service.restore_history(cp["id"])
    assert service.info()["level"] == 40 and service.info()["mainSkill"] == "Fireball"
    # A compound operation (new build = new + class + level) is one undo step.
    service.new_build("Ranger", "Deadeye", 50)
    service.undo()
    assert service.info()["className"] == "Witch"


TALISMAN = """Item Class: Talismans
Rarity: Unique
Hysseg's Claw
Familial Talisman
--------
Item Level: 75
--------
Minions deal 49% increased Damage (implicit)
--------
Grants Skill: Level 16 Cackling Companions
92% increased Physical Damage
5% increased Movement Speed
+10 to Strength
+10 to Intelligence
7% increased Damage per Minion"""


@pytest.fixture
def druid(service):
    """Druid/Oracle with a real tree, including an attribute node set to Intelligence."""
    service.new_build("Druid", "Oracle", 88)
    service.call("skills.add", gems=["Fireball"])
    tree = service.call("tree.allocate", ids=[34553])  # Emboldening Lead
    assert tree["failed"] == [] and tree["pointsUsed"] > 5
    for node in tree["nodes"]:
        try:
            service.set_attributes([{"id": node["id"], "attribute": "Intelligence"}])
            break
        except EngineError:
            continue  # not an attribute node
    return service


def _character(svc):
    info = svc.info()
    return info["className"], info["ascendClassName"], info["pointsUsed"]


def test_restore_after_weapon_swap_skill_keeps_tree(druid):
    # Checkpoint, equip a swap talisman and make its slot-bound skill the main one, then go back.
    before = _character(druid)
    cp = druid.checkpoint("before talisman")["undo"][0]
    druid.call("items.equip", text=TALISMAN, slot="Weapon 1 Swap")
    group = next(g for g in druid.call("skills.list") if g.get("slot") == "Weapon 1 Swap")
    druid.call("skills.set_main", group=group["index"])
    assert _character(druid) == before
    druid.restore_history(cp["id"])
    assert _character(druid) == before
    druid.undo()
    assert _character(druid) == before and druid.info()["mainSocketGroup"] == group["index"]
    druid.load(druid.export()["xml"])
    assert _character(druid) == before


def test_failed_load_keeps_the_build_and_later_loads_work(druid):
    # A build whose tree section throws in PoB used to load as an empty Ranger tree without an error, and left the
    # engine so that every later load (undo, import, saved builds) did the same until the worker restarted.
    before = _character(druid)
    xml = druid.export()["xml"]
    # An attribute override without its node lists makes PoB's PassiveSpec:Load throw.
    broken = re.sub(r"(<Spec [^>]*[^/]>)", r"\1<Overrides><AttributeOverride/></Overrides>", xml, count=1)
    assert broken != xml
    cp = druid.checkpoint("good")["undo"][0]
    with pytest.raises(EngineError, match="could not load the build"):
        druid.load(broken)
    assert _character(druid) == before
    druid.new_build("Witch", "Infernalist", 50)
    druid.load(xml)
    assert _character(druid) == before
    druid.new_build("Witch", "Infernalist", 50)
    druid.restore_history(cp["id"])
    assert _character(druid) == before
    with pytest.raises(EngineError, match="could not load the build"):
        druid.load("<PathOfBuilding2><Build")
    assert _character(druid) == before


def test_saved_builds_and_restart(service, tmp_path):
    from pob2.service import PoBService
    from pob2.store import BuildStore

    store = BuildStore(tmp_path)
    svc = PoBService(service.engine, store=store)
    svc.new_build("Witch", "Infernalist", 77)
    saved = svc.save_build("My witch")
    assert saved["level"] == 77 and [b["name"] for b in svc.saved_builds()] == ["My witch"]
    assert svc.save_build("My witch")["id"] == saved["id"]  # same name overwrites
    svc.new_build("Ranger", None, 5)
    svc.open_saved_build(saved["id"])
    assert svc.info()["level"] == 77
    svc.save_now()
    # The old process makes one more change but dies before saving it...
    svc._save_timer.cancel()
    svc.store = None
    svc.call("build.set_level", level=5)
    # ...and a new one (same data folder) comes back with the last saved build.
    restarted = PoBService(service.engine, store=store)
    assert restarted.restore_saved_state() and restarted.info()["level"] == 77
    restarted.delete_saved_build(saved["id"])
    svc = restarted
    assert svc.saved_builds() == []


def test_node_power_and_stat_value(witch):
    witch.call("items.equip", text=WAND)
    nodes = witch.node_power()["nodes"]
    untaken = [n for n in nodes if not n.get("taken")]
    assert untaken and all(n["points"] >= 1 for n in untaken)
    assert max(n["dps"] for n in untaken) > 0
    stats = {s["text"]: s for s in witch.stat_value()["stats"]}
    assert stats["10% increased Spell Damage"]["dpsPercent"] > 0
    assert stats["+50 to maximum Life"]["ehpPercent"] > 0
    assert witch.node_power() is witch.node_power()  # memoised until the build changes


def test_calcs_sections_and_breakdown(witch):
    calcs = witch.calcs_sections()
    assert calcs["skill"] and calcs["mode"] == "EFFECTIVE"
    ids = {s["id"] for s in calcs["sections"]}
    assert {"HitDamage", "Dps"} & ids
    cells = [c for s in calcs["sections"] for u in s["subsections"] for r in u["rows"] for c in r["cells"]]
    ref = next(c["ref"] for c in cells if c.get("breakdown"))
    assert witch.calcs_breakdown(ref)["sections"] is not None
    with pytest.raises(EngineError):
        witch.calcs_breakdown("99.1.1.1")


def test_craft_mods_and_item_worth(witch):
    mods = witch.craft_mods("Attuned Wand")
    assert mods["base"]["name"] == "Attuned Wand" and mods["families"]
    fam = mods["families"][0]
    assert fam["type"] in ("Prefix", "Suffix") and [t["tier"] for t in fam["tiers"]][:1] == [1]
    assert witch.craft_mods("Ultimate Life Flask")["families"]  # flasks have their own pool
    witch.call("items.equip", text=WAND)
    assert witch.gear_slot("Weapon 1")["itemWorth"]["dpsPercent"] > 0


def test_since_import_baseline(witch):
    assert witch.since_import() is None  # a new build has nothing to compare with
    code = witch.export()["code"]
    witch.load(code)
    before = witch.since_import()
    assert before["baseline"]["dps"] == before["now"]["dps"] > 0
    witch.call("items.equip", text=WAND)
    assert witch.since_import()["now"]["dps"] > before["baseline"]["dps"]
    witch.undo()
    witch.undo()
    assert witch.since_import() is None  # undoing the import brings back the old (lack of) baseline


def test_new_build(witch):
    info = witch.info()
    assert info["className"] == "Witch"
    assert info["ascendClassName"] == "Infernalist"
    assert info["level"] == 90
    assert info["mainSkill"] == "Fireball"


def test_summary_has_dps(witch):
    rows = {r["stat"]: r for r in witch.call("stats.summary")["player"]}
    assert rows["TotalDPS"]["value"] > 0
    assert rows["Life"]["value"] > 0


def test_export_import_round_trip(witch):
    before = witch.call("stats.get", keys=["TotalDPS", "Life"])
    code = witch.export()["code"]
    witch.new_build()
    witch.load(code)
    assert witch.call("stats.get", keys=["TotalDPS", "Life"]) == pytest.approx(before)
    assert codec.decode_code(code).startswith("<?xml")


def test_compare_item_does_not_modify_build(witch):
    life = witch.call("stats.get", keys=["Life"])["Life"]
    result = witch.call("stats.compare_item", text=WAND)
    assert result["slot"] == "Weapon 1"
    changes = {c["stat"]: c for c in result["changes"]}
    assert changes["Life"]["delta"] > 0 and changes["Life"]["better"]
    assert witch.call("stats.get", keys=["Life"])["Life"] == life


def test_equip_and_unequip(witch):
    witch.call("items.equip", text=WAND)
    slots = {s["slot"]: s for s in witch.call("items.list")}
    assert slots["Weapon 1"]["item"]["baseName"] == "Attuned Wand"
    witch.call("items.unequip", slot="Weapon 1")
    assert all(s["slot"] != "Weapon 1" for s in witch.call("items.list"))


def test_tree_search_compare_allocate(witch):
    hits = witch.call("tree.search", query="Raw Destruction")
    node = next(n for n in hits if n["name"] == "Raw Destruction")
    preview = witch.call("stats.compare_nodes", add=[node["id"]])
    assert preview["pointDelta"] == node["pathLength"]
    dps = next(c for c in preview["changes"] if c["stat"] == "TotalDPS")
    tree = witch.call("tree.allocate", ids=[node["id"]])
    assert tree["failed"] == []
    assert tree["pointsUsed"] == node["pathLength"]
    assert witch.call("stats.get", keys=["TotalDPS"])["TotalDPS"] == pytest.approx(dps["after"])


def test_tree_url_is_poe2_and_round_trips(witch):
    hits = witch.call("tree.search", query="Raw Destruction")
    witch.call("tree.allocate", ids=[next(n["id"] for n in hits if n["name"] == "Raw Destruction")])
    before = witch.call("tree.get")
    link = witch.call("tree.export_url")
    assert link["url"] == "https://pathofexile2.com/game/passive-skill-tree/" + link["code"]
    assert base64.urlsafe_b64decode(link["code"])[:4] == b"\x00\x00\x00\x07"
    witch.call("tree.reset")
    after = witch.call("tree.import_url", url=link["url"])
    assert after["className"] == before["className"] and after["ascendClassName"] == before["ascendClassName"]
    assert {n["id"] for n in after["nodes"]} == {n["id"] for n in before["nodes"]}


def test_tree_url_official_example(service):
    # Empty Druid tree from pathofexile2.com (class 11, first ascendancy).
    service.new_build()
    tree = service.call("tree.import_url", url="https://pathofexile2.com/game/passive-skill-tree/AAAABwsBAAA=")
    assert tree["className"] == "Druid" and tree["pointsUsed"] == 0


@pytest.mark.parametrize(("ascendancy", "link_id"), [("Deadeye", 1), ("Pathfinder", 3)])
def test_tree_url_uses_official_ascendancy_ids(service, ascendancy, link_id):
    # GGG counts the unreleased second Ranger ascendancy, PoB doesn't.
    service.new_build("Ranger", ascendancy, 90)
    link = service.call("tree.export_url")
    assert base64.urlsafe_b64decode(link["code"])[4:6] == bytes([2, link_id])
    service.new_build("Witch", None, 90)
    tree = service.call("tree.import_url", url=link["url"])
    assert (tree["className"], tree["ascendClassName"]) == ("Ranger", ascendancy)


def test_classes_of_1_0(service):
    service.new_build()
    classes = {c["name"]: c["ascendancies"] for c in service.call("data.classes")}
    assert len(classes) == 10
    assert classes["Duelist"] == ["Knight", "Master at Arms"]
    assert classes["Shadow"] == ["Assassin", "Infiltrator"]


def test_unpicked_choice_passive_grants_nothing(service):
    """PoB lists every option on a choice passive until one is picked; that listing must not count as its stats."""
    service.new_build("Duelist", "Master at Arms", 90)
    node = next(n for n in service.call("tree.search", query="Formative Years") if n.get("choices"))
    skills = {s.removeprefix("Grants Skill: ") for c in node["choices"] for s in c["stats"] if "Grants Skill" in s}
    assert len(skills) == 3
    option_lines = {s for c in node["choices"] for s in c["stats"]}
    assert not option_lines & set(node["stats"]) and not node.get("unread")

    def granted():
        return skills & {g["displayLabel"] for g in service.call("skills.list")}

    service.call("tree.allocate", ids=[node["id"]])
    assert len(granted()) == 1
    # An imported build can hold the passive without a pick: drop the override the allocation made.
    xml, dropped = re.subn(r"<VariantOverride[^>]*/>", "", service.call("build.export_xml")["xml"])
    assert dropped == 1
    service.call("build.load_xml", xml=xml)
    assert service.call("tree.node", id=node["id"])["allocated"] and granted() == set()
    service.set_passive_choice(node["id"], "Pit Fighter")
    assert granted() == {"Blood of the Arena"}


def test_choice_passives(service):
    service.new_build("Duelist", "Master at Arms", 90)
    lessons = next(n for n in service.call("tree.search", query="Lessons in War") if n.get("choices"))
    names = [c["name"] for c in lessons["choices"]]
    assert names == ["Redblade", "Mutewind", "Brinerot"]
    with pytest.raises(EngineError, match="Allocate"):
        service.set_passive_choice(lessons["id"], "Mutewind")
    service.call("tree.allocate", ids=[lessons["id"]])

    def picked():
        node = service.call("tree.node", id=lessons["id"])
        return next(c["name"] for c in node["choices"] if c.get("selected"))

    assert picked() == "Redblade"  # the first effect, as PoB picks on allocation
    # A passive of another choice is refused with the reason, and works once that choice is picked.
    avalanche = next(n for n in service.call("tree.search", query="Avalanche") if n.get("requires"))
    result = service.call("tree.allocate", ids=[avalanche["id"]])
    assert result["failed"] == [avalanche["id"]] and "Mutewind" in result["failedReasons"][str(avalanche["id"])]
    service.set_passive_choice(lessons["id"], "Mutewind")
    assert picked() == "Mutewind"
    assert service.call("tree.allocate", ids=[avalanche["id"]])["failed"] == []
    assert service.tree_layout()["choices"] == {
        str(lessons["id"]): next(c["id"] for c in lessons["choices"] if c["name"] == "Mutewind")
    }
    # The choice survives an official link and a share code.
    link = service.call("tree.export_url")["url"]
    xml = service.call("build.export_xml")["xml"]
    for restore in (("tree.import_url", {"url": link}), ("build.load_xml", {"xml": xml})):
        service.call("tree.reset")
        service.call(restore[0], **restore[1])
        assert picked() == "Mutewind"
        assert service.call("tree.node", id=avalanche["id"])["allocated"]
    # Changing it refunds what depended on the old one.
    service.set_passive_choice(lessons["id"], "Redblade")
    assert not service.call("tree.node", id=avalanche["id"])["allocated"]
    with pytest.raises(EngineError, match="Unknown choice"):
        service.set_passive_choice(lessons["id"], "Nope")


def test_weapon_set_three_needs_the_passive(service):
    service.new_build("Warrior", "Titan", 90)
    node = next(n for n in service.call("tree.search", query="Melee Damage", includeMinor=True) if not n["allocated"])
    with pytest.raises(EngineError, match="no weapon set 3"):
        service.call("tree.allocate", ids=[node["id"]], weaponSet=3)

    service.new_build("Duelist", "Master at Arms", 90)
    unlock = next(
        n
        for n in service.call("tree.search", query="additional Weapon Set")
        if any("Gain an additional Weapon Set" in line for line in n["stats"])
    )
    assert not any("Set 3" in slot for slot in service.call("items.slots"))
    assert service.call("tree.allocate", ids=[unlock["id"]])["failed"] == []
    assert {"Weapon 1 Set 3", "Weapon 2 Set 3"} <= set(service.call("items.slots"))
    before = service.call("health.check")
    node = next(n for n in service.call("tree.search", query="Damage", includeMinor=True) if not n.get("ascendancy"))
    tree = service.call("tree.allocate", ids=[node["id"]], weaponSet=3)
    assert tree["failed"] == [] and any(n.get("weaponSet") == 3 for n in tree["nodes"])
    assert before and service.call("health.check")


def test_bases_use_display_names(service):
    service.new_build()
    bases = service.call("data.bases", query="Wand", limit=500)
    assert any(b["name"] == "Bone Wand" for b in bases)
    assert not any(b["name"].startswith("Metadata/") for b in bases)


def test_tree_layout_has_artwork(service):
    layout = service.tree_layout()
    assert layout["classes"] and layout["ascendancies"]
    notable = next(n for n in layout["nodes"] if n["type"] == "Notable" and not n.get("ascendancy"))
    assert notable["icon"].endswith(".png") and len(notable["frame"]) == 3 and notable["r"] > 0
    assert any(len(e) == 5 for e in layout["edges"])  # orbit arcs


def test_reference_build_compare_and_impact(witch):
    hits = witch.call("tree.search", query="Raw Destruction")
    witch.call("tree.allocate", ids=[next(n["id"] for n in hits if n["name"] == "Raw Destruction")])
    reference = {
        "name": "Test guide",
        "ascendancy": "Witch1",
        "passives": [],
        "skills": [
            {"id": "Metadata/Items/Gems/SkillGemFireball", "level_interval": [1, 100]},
            {"id": "Metadata/Items/Gems/SkillGemDefinitelyMissing", "level_interval": [1, 100]},
        ],
        "inventory_slots": [{"inventory_id": "Amulet1", "slot_x": 0, "additional_text": "<b>{Any} life amulet"}],
    }
    witch.set_reference(json.dumps(reference))
    cmp = witch.reference_compare()
    assert cmp["skills"][0]["name"] == "Fireball" and cmp["skills"][0]["found"]
    assert cmp["unknownGems"] == ["Metadata/Items/Gems/SkillGemDefinitelyMissing"]
    assert cmp["items"][0]["slot"] == "Amulet" and cmp["items"][0]["note"] == "Any life amulet"
    # The guide takes no passives, so everything allocated is "extra" and respeccing loses DPS.
    assert cmp["passives"]["extra"]
    impact = witch.reference_impact()
    assert impact["fullTree"]["removed"] > 0 and impact["fullTree"]["dpsPercent"] < 0
    witch.clear_reference()


def test_advisor_next_point_and_attributes(witch):
    advice = witch.advice()
    assert advice["mode"] == "free"
    step = advice["next"]
    assert step and step["path"][0] == step["first"]["id"] and step["path"][-1] == step["target"]["id"]
    assert step["reason"] and step["perPoint"] > 0

    # Allocate the nearest attribute node, then switch it and check the advice explains it.
    attr = min(
        (n for n in witch.call("tree.search", query="Attribute", includeMinor=True, limit=200) if n.get("isAttribute")),
        key=lambda n: n.get("pathLength") or 99,
    )
    witch.call("tree.allocate", ids=[attr["id"]])
    tree = witch.set_attributes([{"id": attr["id"], "attribute": "Intelligence"}])
    assert next(n for n in tree["nodes"] if n["id"] == attr["id"])["name"] == "Intelligence"
    entry = next(n for n in witch.advice()["attributes"]["nodes"] if n["id"] == attr["id"])
    assert entry["current"] == "Intelligence" and entry["reason"]


def test_advisor_does_not_attach_normal_points_to_weapon_set_nodes(witch):
    # In game a normal point can't connect through a weapon set node, so neither may an advised route.
    hits = witch.call("tree.search", query="Raw Destruction")
    target = next(n for n in hits if n["name"] == "Raw Destruction")
    tree = witch.call("tree.allocate", ids=[target["id"]], weaponSet=1)
    branch = {n["id"] for n in tree["nodes"] if n.get("weaponSet") == 1}
    assert target["id"] in branch

    def points(t):
        return t["pointsUsed"] + t["ascendancyPointsUsed"]

    for step in witch.advice()["steps"]:
        before = points(witch.call("tree.get"))
        after = witch.call("tree.allocate", ids=step["path"])
        assert after["failed"] == []
        # Pathing through the branch would convert it to normal points instead of adding only the step's nodes.
        assert points(after) == before + step["points"]
        assert {n["id"] for n in after["nodes"] if n.get("weaponSet") == 1} == branch
        witch.call("tree.deallocate", ids=[step["path"][0]])


def test_gear_advice(witch):
    witch.call("items.equip", text=WAND)
    slots = {s["slot"]: s for s in witch.gear_slots()}
    assert "Weapon 1" in slots and "Helmet" in slots  # empty standard slots are evaluated too
    wand = witch.gear_slot("Weapon 1", league="Standard")
    assert wand["item"]["baseName"] == "Attuned Wand"
    life = next(m for m in wand["mods"] if "maximum Life" in m["text"])
    assert life["lifeDelta"] > 0 and not life.get("dead")
    assert wand["lookFor"] and wand["lookFor"][0]["percent"] > 0
    assert wand["tradeUrl"].startswith("https://www.pathofexile.com/trade2/search/poe2/Standard?q=")
    helmet = witch.gear_slot("Helmet")
    assert "item" not in helmet and helmet["testBase"] and helmet["headroom"] > 0


def test_gem_advice_and_set_gem(witch):
    advice = witch.gems_advice()
    fireball = next(g for g in advice["groups"] if "Fireball" in g["skills"])
    gem = next(x for x in fireball["gems"] if x["name"] == "Fireball")
    witch.set_gem(fireball["index"], gem["index"], level=1)
    advice = witch.gems_advice()
    assert any(u["kind"] == "level" and u["name"] == "Fireball" for u in advice["upgrades"])


def test_budget_and_item_check(witch):
    budget = witch.budget()
    assert {"spirit", "reserved", "free", "effectiveDps", "reservations", "ehp", "life", "resources"} <= budget.keys()
    mana = next(r for r in budget["resources"] if r["key"] == "Mana")
    assert mana["total"] > 0 and "costPerSecond" in mana  # Fireball spends mana
    assert "totems" not in budget  # not a totem skill
    check = witch.check_item(WAND)
    assert check["slot"] == "Weapon 1" and check["verdict"] in {"upgrade", "sidegrade", "downgrade"}
    fireball = next(s for s in check["skills"] if s["name"] == "Fireball")
    assert fireball["after"] >= fireball["before"] and fireball["isMain"]
    assert any("Effective HP" in r for r in check["reasons"])
    compare = witch.call("stats.compare_item", text=WAND)
    assert (
        "warnings" in compare["budget"] and compare["budget"]["effectiveAfter"] >= compare["budget"]["effectiveBefore"]
    )


FOCUS = """Rarity: Rare
Test Focus
Woven Focus
--------
Item Level: 80
--------
50% increased Spell Damage"""


def ring(name, *mods):
    return "\n".join(["Rarity: Rare", name, "Sapphire Ring", "--------", "Item Level: 80", "--------", *mods])


def test_ring_check_looks_at_both_slots(witch):
    strong = ring("Strong Band", "+150 to maximum Life", "40% increased Spell Damage")
    weak = ring("Weak Band", "+10 to maximum Life")
    new_ring = ring("New Band", "+100 to maximum Life")
    # An empty ring slot costs nothing, so it is the one to fill, also when equipping without a slot.
    witch.call("items.equip", text=strong, slot="Ring 1")
    check = witch.check_item(new_ring)
    assert check["recommended"] == "Ring 2" and "empty" in check["advice"]
    assert witch.call("items.equip", text=weak)["slot"] == "Ring 2"

    check = witch.check_item(new_ring)
    assert [s["slot"] for s in check["slots"]] == ["Ring 1", "Ring 2"]
    first, second = check["slots"]
    assert "Strong Band" in first["replaces"] and first["verdict"] == "downgrade"
    assert "Weak Band" in second["replaces"] and second["verdict"] == "upgrade"
    assert check["slot"] == check["recommended"] == "Ring 2" and check["verdict"] == "upgrade"
    assert check["advice"].startswith("Replace Ring 2 (Weak Band") and "Keep Ring 1 (Strong Band" in check["advice"]
    assert witch.call("stats.compare_item", text=new_ring)["slot"] == "Ring 2"

    # A named slot is the one described, with the better one still pointed out.
    named = witch.check_item(new_ring, "Ring 1")
    assert named["slot"] == "Ring 1" and named["verdict"] == "downgrade" and named["recommended"] == "Ring 2"
    assert len(named["slots"]) == 2

    # Worse than both: keep them.
    assert witch.check_item(ring("Bad Band", "+1 to maximum Mana"))["advice"].startswith("Keep the rings you have")
    # Only rings are compared across slots.
    assert "slots" not in witch.check_item(WAND)


def test_item_check_focus_goes_off_hand(witch):
    # Upstream maps a Focus to a "Focus" slot that does not exist.
    assert witch.check_item(FOCUS)["slot"] == "Weapon 2"


SOCKETED_COAT = """Rarity: RARE
Test Coat
Conjurer Mantle
Item Level: 80
Sockets: S S
Rune: Citaqualotl's Thesis
Rune: None
+100 to maximum Life"""


def test_socket_advice_and_plan(witch):
    witch.call("items.equip", text=SOCKETED_COAT, slot="Body Armour")
    advice = witch.socket_advice()
    coat = next(s for s in advice["slots"] if s["slot"] == "Body Armour")
    first, empty = coat["sockets"]
    assert first["current"] == "Citaqualotl's Thesis" and "score" in first["worth"]
    assert empty["current"] == "None" and empty["legalOptions"] > 0
    # Ancient augments share one character-wide limit, so another is flagged, not offered as legal.
    blocked = witch.call("sockets.analyze", slot="Body Armour", limit=200)["slots"][0]["sockets"][1]["alternatives"]
    ancient = [a for a in blocked if a.get("limitId") == "AncientAugment"]
    assert ancient and all(a.get("blockedBy") for a in ancient)
    # "Legacy of" runes are bound to the item they came on since 1.0: never offered.
    assert not any(a["name"].startswith("Legacy of") for a in blocked)
    # Limits count every equipped item even when only one slot is analysed.
    witch.call("items.equip", text="Rarity: RARE\nTest Boots\nIron Greaves\nItem Level: 80\nSockets: S\nRune: None")
    boots = witch.call("sockets.analyze", slot="Boots", limit=200)["slots"][0]["sockets"][0]["alternatives"]
    ancient = next(a for a in boots if a.get("limitId") == "AncientAugment")
    assert ancient["blockedBy"][0]["slot"] == "Body Armour"
    before = witch.call("stats.get", keys=["TotalEHP", "Life"])
    plan = witch.socket_plan(max_swaps=2)
    assert plan["steps"] and plan["total"]["score"] > 0
    assert witch.call("stats.get", keys=["TotalEHP", "Life"]) == before  # nothing changed


UNNAMED_HEARTWOOD, ANCESTRAL_BOND = 52374, 45202


def test_budget_spell_totem_cap(service):
    # Spell Totem OVERRIDEs the totem limit to 2, which drops Unnamed Heartwood's +1;
    # in game the doubled limit is 6 ((2 + 1) x 2).
    service.new_build("Druid", "Oracle", 90)
    service.call("tree.allocate", ids=[UNNAMED_HEARTWOOD, ANCESTRAL_BOND])
    service.call(
        "skills.add",
        gems=[{"name": "Grim Pillars", "level": 20}, {"name": "Spell Totem", "level": 19, "quality": 20}],
    )
    service.call("config.custom_mods", text="+296 to Spirit")
    budget = service.budget()
    assert budget["ancestralBond"] and budget["spirit"] == 396
    assert (budget["totemCap"], budget["totems"], budget["free"]) == (6, 5, 21)
    # Totems stay out when another skill is the main skill: Spirit still counts all five.
    service.call("skills.add", gems=["Fireball"], makeMain=True)
    other = service.budget()
    assert "totems" not in other and other["free"] == 21
    service.call("skills.set_main", group=1)
    # "# of Summoned Totems" can raise the cap; Spirit still limits the totems.
    service.call("config.set", values={"TotemsSummoned": 7})
    budget = service.budget()
    assert (budget["totemCap"], budget["totems"], budget["spiritLimited"]) == (7, 5, True)
    service.call("config.set", values={"TotemsSummoned": 3})
    assert service.budget()["totems"] == 3


def test_reference_reports_gaps_in_a_1_0_guide(service):
    """1.0 planner files use Charm1, don't say which effect a choice passive takes, and can skip linking passives."""
    service.new_build("Duelist", "Master at Arms", 90)
    guide = {
        "ascendancy": "Duelist1",
        "passives": [{"id": i} for i in ("AscendancyDuelist1StyleSelection1", "strength54", "strength54")],
        "inventory_slots": [{"inventory_id": "Charm1", "slot_x": 0}, {"inventory_id": "Weapon3", "slot_x": 0}],
    }
    service.set_reference(json.dumps(guide))
    cmp = service.reference_compare()
    assert [i["slot"] for i in cmp["items"]] == ["Charm 1", "Weapon 1 Set 3"]
    assert cmp["passives"]["undecided"][0]["name"] == "Formative Years"
    assert len(cmp["passives"]["undecided"][0]["options"]) == 3
    assert "strength54" not in cmp["passives"]["unknown"] and len(cmp["passives"]["disconnected"]) == 2
    applied = service.apply_reference_tree()
    assert [n["id"] for n in applied["skipped"]] == [n["id"] for n in cmp["passives"]["disconnected"]]
    service.clear_reference()


def test_reference_rejects_non_build_files(service):
    with pytest.raises(ValueError):
        service.set_reference("not json")
    with pytest.raises(ValueError):
        service.set_reference('{"hello": 1}')


def test_config_affects_dps(witch):
    base = witch.call("stats.get", keys=["TotalDPS"])["TotalDPS"]
    witch.call("config.set", values={"conditionEnemyShocked": True})
    assert witch.call("stats.get", keys=["TotalDPS"])["TotalDPS"] > base
    witch.call("config.set", values={"conditionEnemyShocked": False})


def test_unknown_gem_warns(service):
    service.new_build()
    group = service.call("skills.add", gems=["Fireball", "Definitely Not A Gem"])
    assert group["warnings"] and "Definitely Not A Gem" in group["warnings"][0]


def test_errors_are_reported(service):
    with pytest.raises(EngineError) as exc:
        service.call("items.parse", text="garbage")
    assert exc.value.code == "bad_request"
    with pytest.raises(EngineError) as exc:
        service.call("no.such_method")
    assert exc.value.code == "method_not_found"


def test_layout(service):
    layout = service.tree_layout()
    assert len(layout["nodes"]) > 1000
    ids = {n["id"] for n in layout["nodes"]}
    assert all(e[0] in ids and e[1] in ids for e in layout["edges"][:200])


def test_unread_passive_lines_are_reported(service):
    service.new_build("Duelist", "Master at Arms", 90)
    hit = next(n for n in service.call("tree.search", query="Tsoatha's Blessing") if n["type"] == "Notable")
    node = service.call("tree.node", id=hit["id"])
    assert node["unread"] and set(node["unread"]) <= set(node["stats"])
    unread = service.call("stats.compare_nodes", add=[hit["id"]])["unread"]
    assert hit["id"] in [n["id"] for n in unread]
    # Lines about the tree itself (a choice passive) are not missing stats.
    layout = service.tree_layout()
    assert not any(line.startswith("Select ") for n in layout["nodes"] for line in n.get("unread") or [])
    service.set_points(ascendancy=8)  # nearby ones are ascendancy passives, only offered with points to spend
    plan = service.call("advisor.plan")
    assert plan["unmeasured"] and all(u["lines"] for u in plan["unmeasured"])


def test_convert_old_tree(service):
    service.new_build("Warrior", "Titan", 90)
    with pytest.raises(EngineError, match="already uses"):
        service.call("tree.convert")
    xml = service.call("build.export_xml")["xml"].replace('treeVersion="1_0"', 'treeVersion="0_5"')
    service.call("build.load_xml", xml=xml)
    info = service.info()
    assert (info["treeVersion"], info["latestTreeVersion"]) == ("0_5", "1_0")
    assert any(f["area"] == "passive tree" for f in service.call("health.check")["findings"])
    notables = sorted(
        (n for n in service.call("tree.search", query="increased", limit=400) if n["type"] == "Notable"),
        key=lambda n: n.get("pathLength") or 99,
    )
    for node in notables[:12]:
        tree = service.call("tree.allocate", ids=[node["id"]])
    attributes = [n["id"] for n in tree["nodes"] if n.get("isAttribute")]
    service.set_attributes([{"id": i, "attribute": "Dexterity"} for i in attributes])
    before = service.call("tree.get")
    after = service.call("tree.convert")
    result = after["conversion"]
    assert after["treeVersion"] == "1_0"
    assert (after["className"], after["ascendClassName"]) == ("Warrior", "Titan")
    assert result["kept"] > 0
    assert (
        not set(attributes)
        - {n["id"] for n in after["nodes"]}
        - {n["id"] for n in result["removed"] + result["unlinked"]}
    )
    assert all(n["name"] == "Dexterity" for n in after["nodes"] if n.get("isAttribute"))
    service.undo()
    undone = service.call("tree.get")
    assert undone["treeVersion"] == "0_5" and undone["pointsUsed"] == before["pointsUsed"]


RARE_RING = """Item Class: Rings
Rarity: Rare
Doom Whorl
Sapphire Ring
--------
Item Level: {level}
--------
+25% to Cold Resistance (implicit)
--------
+85 to maximum Life
Adds 3 to 60 Lightning damage to Attacks
+30% to Fire Resistance
6 Life Regeneration per second{extra}"""


def test_reforge_advice_and_apply(service):
    service.new_build("Sorceress", None, 90)
    service.call("skills.add", gems=["Fireball 20/0"], makeMain=True)
    service.call("items.equip", text=RARE_RING.format(level=80, extra=""), slot="Ring 1")
    advice = service.call("reforge.advise", slot="Ring 1")
    assert [m["type"] for m in advice["mods"]] == ["Prefix", "Prefix", "Suffix", "Suffix"]
    # The basic material stops at item level 64; the others set a floor for what can roll.
    assert [m["name"] for m in advice["materials"] if m["usable"]] == ["Auric Gold", "Eternal Gold"]
    life, attack, _, regen = advice["mods"]
    assert life["worth"] > 1 and abs(attack["worth"]) < 0.05
    auric, eternal = regen["options"]
    assert auric["outcomes"] > eternal["outcomes"] > 0
    # One reforge marks one modifier: the attack line, worth nothing here, not the life line.
    assert len(advice["recommended"]) == 1 and advice["gain"] == advice["recommended"][0]["average"]
    best, others = advice["recommended"][0], advice["alternatives"]
    assert all(o["row"] != best["row"] and o["average"] <= best["average"] for o in others)
    offered = [o["lines"] for o in [best, *others]]
    assert attack["lines"] in offered and life["lines"] not in offered
    pick = next(o for o in [best, *others] if o["lines"] == attack["lines"])

    with pytest.raises(EngineError, match="exactly one"):
        change = {"indexes": attack["indexes"], "id": pick["best"][0]["id"]}
        service.call("reforge.apply", slot="Ring 1", changes=[change, {"indexes": regen["indexes"], "id": "x"}])
    with pytest.raises(EngineError, match="can't roll"):
        service.call("reforge.apply", slot="Ring 1", changes=[{"indexes": attack["indexes"], "id": "Nope"}])
    service.call("reforge.apply", slot="Ring 1", changes=[{"indexes": attack["indexes"], "id": pick["best"][0]["id"]}])
    again = service.call("reforge.advise", slot="Ring 1")
    assert "only be reforged once" in again["blocked"]
    service.undo()
    assert not service.call("reforge.advise", slot="Ring 1").get("blocked")


def test_import_page_fills_in_missing_skills_and_weapons(service):
    link = "https://poe.ninja/poe2/profile/acc-1234/standard/character/MyChar"
    service.new_build(class_name="Sorceress", level=40)
    code = service.export()["code"]
    skills = [
        [{"name": "Spark", "level": 9}, {"name": "Pierce I", "level": None}],
        [{"name": "Not A Gem", "level": 3}],
    ]
    weapon = "Rarity: Rare\nStorm Song\nAttuned Wand\n--------\nItem Level: 40\n--------\n30% increased Spell Damage"
    result = service.import_page(link, code, skills, [{"set": 1, "text": weapon}, {"set": 2, "text": weapon}])
    assert result["info"]["name"] == "MyChar" and not result["updated"]
    worn = {i["slot"] for i in service.call("items.list") if i.get("item")}
    assert {"Weapon 1", "Weapon 1 Swap"} <= worn
    spark = next(g for g in service.call("skills.list") if g["gems"][0]["name"] == "Spark")
    assert spark["isMain"] and [g["level"] for g in spark["gems"]] == [9, 1]
    assert any("Not A Gem" in n for n in result["notes"])

    # Supports alone join the group that is already there, and an update keeps the Config tab.
    service.call("config.set", values={"conditionFullLife": True})
    code = service.export()["code"]
    more = [[{"name": "Spark", "level": 9}, {"name": "Pierce I", "level": None}]]
    again = service.import_page(link, code, more, [])
    assert again["updated"]
    assert sum(g["gems"][0]["name"] == "Spark" for g in service.call("skills.list")) == 1
    assert service._changed_config().get("conditionFullLife") is True
    group = service.call("skills.add", gems=["Frostbolt 5/0"])["index"]
    joined = service.call("skills.add", gems=["Pierce I 1/0"], group=group)
    assert [g["name"] for g in joined["gems"]] == ["Frostbolt", "Pierce I"]
    with pytest.raises(ValueError, match="character link"):
        service.import_page("https://example.com/x", code, [], [])


def test_import_page_sets_quest_rewards(service):
    options = {c["var"]: c for c in service.call("config.list", all=True)}
    known = set(quests.PAGE_QUESTS.values()) | set(quests.TEXT_QUESTS.values())
    assert known == {var for var in options if var.startswith("questAct")}, "PoB's quests changed: update PAGE_QUESTS"
    link = "https://poe.ninja/poe2/profile/acc-1234/standard/character/Quester"
    service.new_build(class_name="Duelist", level=50)
    service.call("config.set", values={var: False for var in options if options[var]["type"] == "check"})
    code = service.export()["code"]
    charm, draught = "questAct 2Valley of the TitansMedallion", "questAct 3Venom CryptsVenom Draught"
    tattoo, mana = "questAct 4Halls Of The DeadTawhoa's Test", "questAct 4Eye of HinekoraSilent Hall"
    rewards = [
        {"id": 34570, "status": "earned", "text": "+10% to Cold Resistance"},
        {"id": 22820, "status": "earned", "text": "Sun Clan Relic\n30% increased Charm Effect Duration\n+1 Charm Slot"},
        {"id": 52660, "status": "earned", "title": "The Venom Crypts - Venom Draught", "text": ""},
        {"id": 30762, "status": "earned", "title": "Tattoo of Tawhoa", "text": "Dexterity Tattoo of Tawhoa"},
        {"id": 9654, "status": "missing", "text": ""},
        {"id": 48343, "status": "earned", "title": "Not in PoB yet", "text": "+7 to maximum Life"},
        {"id": 55625, "status": "upcoming", "text": ""},
        {"id": 41001, "status": "earned", "title": "Gemcrust Skull", "text": "+40 to Maximum Spirit"},
    ]
    result = service.import_page(link, code, [], [], rewards)

    def values():
        return {c["var"]: c.get("value") for c in service.call("config.list", all=True)}

    now = values()
    assert now["questAct 1ClearfellBeira"] is True and not now[mana]
    assert now["questAct 5Blighted CryptThe Blighted"] is True and not now["questAct 5CisternsRestoring the Supply"]
    assert "Charm Effect Duration" in now[charm] and now[tattoo] == "+5 to Dexterity"
    assert [c["var"] for c in result["questChoices"]] == [draught]
    assert "+7 to maximum Life" in service.call("config.custom_mods")["text"]
    assert any("+7 to maximum Life" in n for n in result["notes"])

    # An update takes what is earned from the page, and remembers the pick the page doesn't know.
    pick = result["questChoices"][0]["options"][2]
    service.call("config.set", values={draught: pick, mana: False})
    rewards[4]["status"] = "earned"
    again = service.import_page(link, code, [], [], rewards)
    now = values()
    assert again["updated"] and not again["questChoices"] and not again["notes"]
    assert now[draught] == pick and now[mana] is True
    assert service.call("config.custom_mods")["text"].count("+7 to maximum Life") == 1

    # An older import put the Act 5 rewards in Custom modifiers; with the quest option on too they count twice.
    service.call("config.custom_mods", text="+7 to maximum Life\n+40 to Spirit")
    assert any("+40 to Spirit is counted twice" in f["message"] for f in service.call("health.check")["findings"])
    service.import_page(link, code, [], [], rewards)
    assert service.call("config.custom_mods")["text"] == "+7 to maximum Life"
    assert not any("counted twice" in f["message"] for f in service.call("health.check")["findings"])


def test_custom_mods_can_be_changed_after_a_reload(service):
    service.new_build(class_name="Duelist", level=50)

    def life():
        return service.call("stats.get", keys=["Life"])["Life"]

    base = life()
    service.call("config.custom_mods", text="+50 to maximum Life")
    one = life()
    service.call("build.load_xml", xml=service.export()["xml"], name="x")
    assert one > base and life() == one
    assert service.call("config.custom_mods")["text"] == "+50 to maximum Life"
    service.call("config.custom_mods", text="+100 to maximum Life")
    assert life() > one
    service.call("config.custom_mods", text="")
    assert life() == base


def test_gem_advice_skips_removed_supports_and_uncalculated_skills(service):
    service.new_build("Duelist", "Master at Arms", 38)
    service.call("items.equip", text="Rarity: Rare\nTest Maul\nFelled Greatclub\n--------\nItem Level: 20")
    service.call("skills.add", gems=["Boneshatter 8/0", "Bleed I 1/0"])
    # Herald of Thunder hits but PoB has no rate for it. (Herald of Ash no longer counts: upstream PR 2750 marks its
    # buff as dealing no damage.)
    service.call("skills.add", gems=["Herald of Thunder 5/0", "Magnified Area I 1/0"], makeMain=False)
    advice = service.gems_advice()
    removed = {"Bleed I", "Bleed II", "Bleed III", "Poison I", "Armour Break"}
    offered = [alt["name"] for g in advice["groups"] if g.get("swap") for alt in g["swap"]["alternatives"]]
    assert not removed & set(offered)
    assert all(alt["score"] > 0 for g in advice["groups"] if g.get("swap") for alt in g["swap"]["alternatives"])
    assert {"name": "Bleed I", "problem": "No longer in the game"}.items() <= advice["problems"][0].items()
    herald = next(g for g in advice["groups"] if g["skills"][0] == "Herald of Thunder")
    assert herald["uncalculated"] and herald["measuredOn"] == "build"
    assert all(abs(u["gain"]["dpsPercent"]) < 1000 for u in advice["upgrades"])
    names = {g["name"] for g in service.call("data.gems", query="bleed", support=True)}
    assert not removed & names
    assert "Open Wound" in {g["name"] for g in service.call("data.gems", query="wound", support=True)}


def test_allocating_attribute_nodes_takes_the_chosen_attribute(witch):
    nodes = witch.call("tree.search", query="Attribute", includeMinor=True, limit=400)
    far = min((n for n in nodes if n.get("isAttribute") and n.get("pathLength", 0) > 3), key=lambda n: n["pathLength"])
    path = witch.call("tree.attribute_path", ids=[far["id"]])
    assert far["id"] in path["nodes"] and "current" not in path
    assert [o["name"] for o in path["options"]] == ["Strength", "Dexterity", "Intelligence"]
    tree = witch.call("tree.allocate", ids=[far["id"]], attribute="Dexterity")
    picked = {n["id"]: n["name"] for n in tree["nodes"] if n.get("isAttribute")}
    assert picked == dict.fromkeys(path["nodes"], "Dexterity")
    # An allocated one reports its pick; a pick doesn't leak into the next allocation, and others are left alone.
    assert witch.call("tree.attribute_path", ids=[far["id"]])["current"] == "Dexterity"
    witch.set_attributes([{"id": far["id"], "attribute": "Strength"}])
    nodes = witch.call("tree.search", query="Attribute", includeMinor=True, limit=400)
    near = min((n for n in nodes if n.get("isAttribute") and n.get("pathLength")), key=lambda n: n["pathLength"])
    tree = witch.call("tree.allocate", ids=[near["id"]], attribute="Intelligence")
    names = {n["id"]: n["name"] for n in tree["nodes"]}
    assert names[near["id"]] == "Intelligence" and names[far["id"]] == "Strength"
    with pytest.raises(EngineError, match="Unknown attribute"):
        witch.set_attributes([{"id": near["id"], "attribute": "Luck"}])


def test_reforge_limits(service):
    low = service.call("reforge.advise", slot="Ring 1", text=RARE_RING.format(level=30, extra=""))
    assert [m["name"] for m in low["materials"] if m["usable"]] == ["Vermilion Gold"]
    corrupted = RARE_RING.format(level=80, extra="\n--------\nCorrupted")
    assert "Corrupted" in service.call("reforge.advise", slot="Ring 1", text=corrupted)["blocked"]
    marked = service.call(
        "reforge.advise", slot="Ring 1", text=RARE_RING.format(level=80, extra="\nForgemark (Jewellery)")
    )
    assert marked["mods"][-1]["marked"]
    # Without a slot the item picks its own.
    assert service.call("reforge.advise", text=RARE_RING.format(level=80, extra=""))["slot"] == "Ring 1"
    jewel = "Rarity: RARE\nTest Shard\nSapphire\n--------\nItem Level: 80\n--------\n10% increased Spell Damage"
    with pytest.raises(EngineError, match="jewel socket"):
        service.call("reforge.advise", text=jewel)
    with pytest.raises(EngineError, match="doesn't fit"):
        service.call("reforge.advise", slot="Gloves", text=RARE_RING.format(level=80, extra=""))


def test_points_the_character_has(service):
    service.new_build("Witch", "Infernalist", 40)
    service.call("skills.add", gems=["Fireball 20/0"], makeMain=True)
    status = service.call("points.get")
    assert status["passive"]["estimated"] and not status["ascendancy"]["known"]
    # Ascendancy trials can't be seen: none are assumed free, so the advisor doesn't suggest ascendancy passives.
    assert status["ascendancy"]["free"] == 0
    assert not any(s["target"].get("ascendancy") for s in service.advice("balanced")["steps"])
    # An estimate is only a hint.
    hint = next(f for f in service.call("health.check")["findings"] if f["area"] == "passive points")
    assert hint["severity"] == "low" and hint["message"].startswith("Up to")

    used = status["passive"]["used"]
    service.set_points(passive=used + 2, ascendancy=2)
    found = {f["area"]: f for f in service.call("health.check")["findings"]}
    assert found["passive points"]["message"].startswith("2 unspent passive points")
    assert found["ascendancy"]["message"] == "2 unspent ascendancy points"
    assert service.advice("balanced")["points"]["ascendancy"]["free"] == 2

    # Kept in the build file, and a level gained adds a point.
    service.load(service.call("build.export_xml")["xml"])
    service.call("build.set_level", level=41)
    after = service.call("points.get")
    assert after["passive"]["known"] and after["passive"]["available"] == used + 3
    assert after["ascendancy"]["available"] == 2

    # What a character from the game has spent is what it has.
    service.call("points.set", record=True)
    after = service.call("points.get")
    assert after["passive"]["free"] == 0 and after["ascendancy"]["known"] and after["ascendancy"]["available"] == 0
    assert not any(f["area"] in ("passive points", "ascendancy") for f in service.call("health.check")["findings"])
    step = service.advice("balanced")["next"]
    service.call("tree.allocate", ids=step["path"])
    over = next(f for f in service.call("health.check")["findings"] if f["area"] == "passive points")
    assert over["message"].startswith(f"{len(step['path'])} more passive point")
    service.set_points(clear=True)
    assert service.call("points.get")["passive"]["estimated"]


def test_class_dependent_passives_show_the_class_version(service):
    # 1.0 passives that are different for some classes: a Duelist's Feel no Pain is Effortless Grace.
    service.new_build("Duelist", "Master at Arms", 61)
    nodes = {n["id"]: n for n in service.tree_layout()["nodes"]}
    assert nodes[44836]["name"] == "Effortless Grace" and nodes[44836]["icon"].endswith("newnewattackspeed.png")
    assert nodes[47150]["name"] == "Stun Threshold"
    assert service.call("tree.node", id=44836)["name"] == "Effortless Grace"
    service.new_build("Mercenary", None, 61)
    assert {n["id"]: n for n in service.tree_layout()["nodes"]}[44836]["name"] == "Feel no Pain"


def test_items_above_the_character_level_are_flagged(service):
    service.new_build("Mercenary", None, 64)
    sword = "Rarity: Rare\nGolem Scalpel\nAncestral Sword\nRequires: Level 76\nItem Level: 81\n+11 to Maximum Rage"
    check = service.check_item(sword)
    assert check["levelShort"] == {"need": 76, "have": 64}
    assert check["warnings"][0].startswith("Needs level 76")
    uniques = [r for g in service.call("gear.uniques", limit=50) for r in g["items"]]
    assert uniques and all((r.get("levelRequirement") or 0) <= 64 for r in uniques)


def test_quest_rewards_are_the_six_acts_of_1_0(service):
    labels = [c["label"] for c in service.call("config.list", all=True) if c["var"].startswith("quest")]
    assert not [label for label in labels if "Interlude" in label or "Epilog" in label]
    assert any(label.startswith("Act 5") for label in labels)
    # 4 weapon-set points per act, 24 in all: a level 100 character has 99 + 24.
    service.new_build(class_name="Duelist", level=100)
    assert service.call("points.get")["passive"]["available"] == 123
