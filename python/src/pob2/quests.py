"""Quest rewards on a poe.ninja character page, matched to PoB's quest options in the Config tab.

poe.ninja's Path of Building code marks every quest reward as not earned. Its page does list what the character earned,
but the game doesn't always report which option was picked where there is a choice.
"""

from __future__ import annotations

import re

# poe.ninja's id of each reward (the same in every page language) -> PoB's config option.
PAGE_QUESTS = {
    34570: "questAct 1ClearfellBeira",
    46213: "questAct 1FreythornKing In The Mists",
    17386: "questAct 1Ogham ManorCandlemass",
    22820: "questAct 2Valley of the TitansMedallion",
    49308: "questAct 2Spires of DesharSisters of Garukhan Shrine",
    52660: "questAct 3Venom CryptsVenom Draught",
    49123: "questAct 3Jiquani's MachinariumBlackjaw",
    14354: "questAct 3Azak BogIgnagduk",
    61963: "questAct 4Eye of HinekoraTribal Medicine",
    9654: "questAct 4Eye of HinekoraSilent Hall",
    30762: "questAct 4Halls Of The DeadTawhoa's Test",
    61559: "questAct 4Halls Of The DeadTasalio's Test",
    7855: "questAct 4Halls Of The DeadNgamahu's Test",
    64768: "questAct 4Abandoned PrisonGoddess of Justice",
}

# 1.0 rewards whose page id isn't known yet, found by their text instead (lines as _lines gives them, without
# "maximum", which the page and PoB don't always both write).
TEXT_QUESTS = {
    ("5% increased life",): "questAct 5CisternsRestoring the Supply",
    ("+40 to spirit",): "questAct 5Blighted CryptThe Blighted",
}


def quest_option(reward_id: int, text: str) -> str | None:
    """PoB's config option for a reward on the page: by its id, else by its text (None when neither is known)."""
    if reward_id in PAGE_QUESTS:
        return PAGE_QUESTS[reward_id]
    return TEXT_QUESTS.get(tuple(line.replace("maximum ", "") for line in _lines(text)))


def _lines(text: str) -> list[str]:
    """Stat lines without the wording differences between poe.ninja and PoB."""
    lines = (re.sub(r"\s+", " ", line.lower().replace("global ", "")).strip() for line in text.splitlines())
    return [line for line in lines if line]


def picked_option(text: str, options: list[str]) -> str | None:
    """The option a reward's text on the page names, or None when it names none (or it isn't clear which)."""
    shown = _lines(text)
    found = [option for option in options if set(_lines(option)) <= set(shown)]
    if not found:
        # The attribute tattoos are listed by name only, such as "Dexterity Tattoo of Tawhoa".
        found = [o for o in options if any(line.startswith(o.lower().split()[-1] + " tattoo") for line in shown)]
    return found[0] if len(found) == 1 else None
