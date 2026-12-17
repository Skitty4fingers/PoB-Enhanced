"""Castle war feed: normalising, sorting and filtering GGG's castles API (no network)."""

from datetime import datetime, timezone

import httpx
import pytest

from pob2 import castles, market

NOW = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)


def _castle(index, faction, account, adjacent, captured="2026-12-17T10:00:00Z", strength=0.5, commanders=3, flags=None):
    return {
        "index": index,
        "block_x": index,
        "block_y": 0,
        "captured": captured,
        "faction": faction,
        "account": account,
        "relative_strength": strength,
        "commanders": commanders,
        "adjacent_castle_indices": adjacent,
        "flags": flags or {},
    }


PAYLOAD = {
    "data": [
        _castle(0, "Ezomyte", "Alpha#0001", [1, 2], strength=1, commanders=40),
        _castle(1, "Karui", "Beta#0002", [0, 2, 3], captured="2026-12-17T11:30:00Z", strength=0.1),
        _castle(2, "Ezomyte", "Alpha#0001", [0, 1], captured="2026-12-15T12:00:00Z", flags={"blood_moon": True}),
        # 99 is not in the feed: dropped from the neighbours.
        _castle(3, "Maraketh", "Gamma#0003", [1, 99], strength=0.7, flags={"under_attack": False}),
    ],
    "meta": {"last_update": "2026-12-17T11:58:00Z"},
}


@pytest.fixture
def feed(monkeypatch):
    calls = []

    def fake(url, ttl, **kw):
        calls.append(url)
        return PAYLOAD

    monkeypatch.setattr(market, "_get_json", fake)
    monkeypatch.setattr(market, "default_league", lambda: "Conquerors of Wraeclast")
    return calls


def test_war_normalises_and_summarises(feed):
    state = castles.war(now=NOW)
    assert feed == ["https://web.poecdn.com/api/endgame-castles/Conquerors%20of%20Wraeclast"]
    assert state["league"] == "Conquerors of Wraeclast" and state["updated"] == "2026-12-17T11:58:00Z"
    by = {c["index"]: c for c in state["castles"]}
    assert by[0]["held_hours"] == 2.0 and by[2]["held_hours"] == 48.0
    assert by[1]["enemy_neighbours"] == [0, 2, 3] and by[1]["frontline"]
    assert by[3]["adjacent"] == [1]
    assert by[2]["flags"] == ["blood_moon"] and by[3]["flags"] == []
    assert by[0]["profiles"]["ninja"] == "https://poe.ninja/poe2/profile/Alpha-0001"
    summary = state["summary"]
    assert list(summary["factions"]) == ["Ezomyte", "Maraketh", "Karui"]
    assert summary["factions"]["Ezomyte"] == {"castles": 2, "commanders": 43, "frontline": 2}
    assert summary["top_holders"][0] == {"account": "Alpha#0001", "castles": 2}
    assert summary["most_contested"][0] == 1
    assert summary["latest_captures"][0] == 1
    assert summary["flagged"] == [{"index": 2, "flags": ["blood_moon"]}]


@pytest.mark.parametrize(
    ("kwargs", "expected"),
    [
        ({"faction": "ezomyte", "sort": "index"}, [0, 2]),
        ({"account": "alpha#0001", "sort": "index"}, [0, 2]),
        ({"account": "Beta"}, [1]),
        ({"flagged_only": True}, [2]),
        ({"sort": "weakest", "limit": 2}, [1, 2]),
        ({"sort": "strongest", "limit": 1}, [0]),
        ({"sort": "oldest", "limit": 1}, [2]),
    ],
)
def test_query(feed, kwargs, expected):
    state = castles.war(now=NOW)
    assert [c["index"] for c in castles.query(state, **kwargs)] == expected


def test_unknown_sort(feed):
    with pytest.raises(ValueError, match="Unknown sort"):
        castles.query(castles.war(now=NOW), sort="bogus")


def test_league_without_war(monkeypatch):
    def not_found(url, ttl, **kw):
        request = httpx.Request("GET", url)
        raise httpx.HTTPStatusError("404", request=request, response=httpx.Response(404, request=request))

    monkeypatch.setattr(market, "_get_json", not_found)
    with pytest.raises(ValueError, match="No castle war data for league 'Standard'"):
        castles.war("Standard")


@pytest.mark.engine
def test_castle_areas_and_route(service, feed):
    from fastapi.testclient import TestClient

    from pob2 import workspaces
    from pob2.web.app import create_app

    areas = service.castle_areas()
    assert {"Ezomyte", "Maraketh", "Karui"} <= set(areas)
    assert areas["Ezomyte"]["level"] == 80 and areas["Ezomyte"]["bosses"]
    workspaces.registry._services[workspaces.DEFAULT] = service
    try:
        with TestClient(create_app(with_mcp=False)) as client:
            body = client.get("/api/castles").json()
    finally:
        workspaces.registry._services.pop(workspaces.DEFAULT, None)
    assert [c["index"] for c in body["castles"]] == [0, 1, 2, 3]
    assert set(body["areas"]) == {"Ezomyte", "Maraketh", "Karui"}


def test_art_is_optional_and_name_checked(tmp_path, monkeypatch):
    monkeypatch.setattr(castles, "art_dir", lambda: tmp_path / "castle-art")
    assert castles.art_files() == []
    (tmp_path / "castle-art").mkdir()
    (tmp_path / "castle-art" / "castle.webp").write_bytes(b"RIFF")
    (tmp_path / "castle-art" / "notes.txt").write_text("x")
    assert castles.art_files() == ["castle.webp"]
    assert castles.art_path("castle.webp") == tmp_path / "castle-art" / "castle.webp"
    assert castles.art_path("missing.webp") is None
    assert castles.art_path("../castle.webp") is None


def test_art_route(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from pob2.web.app import create_app

    monkeypatch.setattr(castles, "art_dir", lambda: tmp_path)
    (tmp_path / "castle.webp").write_bytes(b"RIFFdata")
    with TestClient(create_app(with_mcp=False)) as client:
        r = client.get("/api/castles/art/castle.webp")
        assert r.status_code == 200 and r.content == b"RIFFdata" and r.headers["content-type"] == "image/webp"
        assert client.get("/api/castles/art/nope.webp").status_code == 404
        assert client.get("/api/castles/art/..secret.webp").status_code == 404
        # An encoded slash never reaches the route (the page fallback or a 404 answers): nothing outside is read.
        assert client.get("/api/castles/art/..%2Fsecret.webp").headers["content-type"] != "image/webp"
