"""The Conquerors of Wraeclast castle war, from GGG's public castles API.

  https://web.poecdn.com/api/endgame-castles/{league}      every castle: holder, faction, strength, neighbours
                                                           (refreshes about every 3 minutes; 404 for leagues without
                                                           the war, such as Standard)

Holders are account names ("Name#1234"). Their characters stay on poe.ninja: its character API is for its own site, so
this module only builds links to the holder's poe.ninja and pathofexile.com profiles. The user imports a character
from poe.ninja with the bookmark button (see web/src/api/ninja.ts).
"""

from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote

import httpx

from pob2 import market

API = "https://web.poecdn.com/api/endgame-castles/"
FACTIONS = ("Ezomyte", "Maraketh", "Karui")
TTL = 180  # the API's own Cache-Control is ~190 s
# GGG's castle art (castle icon, blood moon, faction town and title art) as WebP, extracted from a local game install
# into <data>/castle-art by a script kept outside this repo. Never shipped: without it the War tab draws plain markers.
ART_DIR = "castle-art"
ART_NAME = re.compile(r"^[a-z0-9-]{1,40}\.webp$")
Sort = Literal["contested", "weakest", "strongest", "commanders", "recent", "oldest", "index"]


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def account_slug(account: str) -> str:
    """Account name as profile URLs write it ("Name#1234" -> "Name-1234")."""
    return account.replace("#", "-")


def profile_links(account: str) -> dict[str, str]:
    slug = quote(account_slug(account), safe="")
    return {
        "ninja": f"{market.NINJA}/poe2/profile/{slug}",
        "official": f"https://www.pathofexile.com/account/view-profile/{slug}",
    }


def fetch(league: str) -> dict[str, Any]:
    """Raw API payload for a league."""
    try:
        return market._get_json(API + quote(league, safe=""), ttl=TTL)
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 404:
            raise ValueError(f"No castle war data for league {league!r} (only the Conquerors leagues have it)") from e
        raise


def default_league() -> str:
    league = market.default_league()
    if not league:
        raise ValueError("Couldn't tell the current league; pass one, e.g. 'Conquerors of Wraeclast'")
    return league


def normalise(payload: dict[str, Any], now: datetime | None = None) -> list[dict[str, Any]]:
    """Castles with derived fields: how long the holder has had it, enemy neighbours, and profile links."""
    now = now or datetime.now(timezone.utc)
    raw = [c for c in payload.get("data") or [] if isinstance(c, dict) and "index" in c]
    faction_of = {c["index"]: c.get("faction") for c in raw}
    castles = []
    for c in raw:
        adjacent = [i for i in c.get("adjacent_castle_indices") or [] if i in faction_of]
        enemies = [i for i in adjacent if faction_of[i] != c.get("faction")]
        captured = _parse_time(c.get("captured"))
        account = c.get("account") or None
        flags = c.get("flags") or {}
        castles.append(
            {
                "index": c["index"],
                "block_x": c.get("block_x"),
                "block_y": c.get("block_y"),
                "faction": c.get("faction"),
                "account": account,
                "captured": c.get("captured"),
                "held_hours": round((now - captured).total_seconds() / 3600, 1) if captured else None,
                "relative_strength": c.get("relative_strength"),
                "commanders": c.get("commanders") or 0,
                "adjacent": adjacent,
                "enemy_neighbours": enemies,
                "frontline": bool(enemies),
                # Keys as GGG sends them (blood moon, under attack); only the truthy ones.
                "flags": sorted(k for k, v in flags.items() if v) if isinstance(flags, dict) else [],
                "profiles": profile_links(account) if account else None,
            }
        )
    castles.sort(key=lambda c: c["index"])
    return castles


def summarise(castles: list[dict[str, Any]], top: int = 5) -> dict[str, Any]:
    factions = {}
    order = {f: i for i, f in enumerate(FACTIONS)}
    for name in sorted({c["faction"] for c in castles if c["faction"]}, key=lambda f: (order.get(f, len(order)), f)):
        own = [c for c in castles if c["faction"] == name]
        factions[name] = {
            "castles": len(own),
            "commanders": sum(c["commanders"] for c in own),
            "frontline": sum(c["frontline"] for c in own),
        }
    holders = Counter(c["account"] for c in castles if c["account"])
    return {
        "castles": len(castles),
        "factions": factions,
        "flagged": [{"index": c["index"], "flags": c["flags"]} for c in castles if c["flags"]],
        "top_holders": [{"account": a, "castles": n} for a, n in holders.most_common(top)],
        "most_contested": [c["index"] for c in sort_castles(castles, "contested")[:top]],
        "latest_captures": [c["index"] for c in sort_castles(castles, "recent")[:top]],
    }


def sort_castles(castles: list[dict[str, Any]], sort: Sort) -> list[dict[str, Any]]:
    keys = {
        "contested": lambda c: (-len(c["enemy_neighbours"]), c["relative_strength"] or 0),
        "weakest": lambda c: (c["relative_strength"] or 0, c["commanders"]),
        "strongest": lambda c: (-(c["relative_strength"] or 0), -c["commanders"]),
        "commanders": lambda c: -c["commanders"],
        "recent": lambda c: c["held_hours"] if c["held_hours"] is not None else float("inf"),
        "oldest": lambda c: -(c["held_hours"] or 0),
        "index": lambda c: c["index"],
    }
    if sort not in keys:
        raise ValueError(f"Unknown sort {sort!r}. Use one of: {', '.join(keys)}")
    return sorted(castles, key=keys[sort])


def war(league: str | None = None, now: datetime | None = None) -> dict[str, Any]:
    """The whole war for a league: every castle plus a summary."""
    league = league or default_league()
    payload = fetch(league)
    castles = normalise(payload, now)
    return {
        "league": league,
        "updated": (payload.get("meta") or {}).get("last_update"),
        "summary": summarise(castles),
        "castles": castles,
    }


def query(
    state: dict[str, Any],
    faction: str | None = None,
    account: str | None = None,
    frontline_only: bool = False,
    flagged_only: bool = False,
    sort: Sort = "contested",
    limit: int = 20,
) -> list[dict[str, Any]]:
    """Filter and sort the castles from war()."""
    castles = state["castles"]
    if faction:
        castles = [c for c in castles if (c["faction"] or "").lower() == faction.strip().lower()]
    if account:
        want = account_slug(account.strip()).lower()

        def holds(c: dict[str, Any]) -> bool:
            held = c["account"] or ""
            return bool(held) and want in (account_slug(held).lower(), held.split("#")[0].lower())

        castles = [c for c in castles if holds(c)]
    if frontline_only:
        castles = [c for c in castles if c["frontline"]]
    if flagged_only:
        castles = [c for c in castles if c["flags"]]
    return sort_castles(castles, sort)[: max(1, limit)]


def areas_by_faction(areas: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """PoB's castle areas (worker data.castleAreas) keyed by the faction that holds them; other war areas by key."""
    return {a["key"]: {k: a[k] for k in ("name", "level", "description", "bosses", "monsters")} for a in areas}


def art_dir() -> Path:
    from pob2 import workspaces  # late: workspaces imports the service, which imports this module

    return workspaces.registry.root / ART_DIR


def art_files() -> list[str]:
    """Names of the castle art files present in the data folder (empty when none were installed)."""
    d = art_dir()
    return sorted(p.name for p in d.glob("*.webp") if ART_NAME.match(p.name)) if d.is_dir() else []


def art_path(name: str) -> Path | None:
    if not ART_NAME.match(name):
        return None
    path = art_dir() / name
    return path if path.is_file() else None
