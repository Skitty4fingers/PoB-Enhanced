"""poe.ninja / trade helpers that don't need the network."""

import json
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from pob2 import codec, market
from pob2.service import PoBService


def test_trade_url_round_trips_query():
    query = market.unique_query("Kaom's Heart", "Conqueror Plate")
    url = market.trade_url("Forbidden Rites", query)
    parsed = urlparse(url)
    assert parsed.path == "/trade2/search/poe2/Forbidden%20Rites"
    assert json.loads(parse_qs(parsed.query)["q"][0]) == query


@pytest.mark.parametrize(
    ("divine", "expected"),
    [(3.25, "3.2 div"), (150, "150 div"), (0.5, "353 ex")],
)
def test_format_price(divine, expected):
    assert market.format_price(divine, {"exalted": 706.5}) == expected


def test_leagues(monkeypatch):
    names = ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"]
    monkeypatch.setattr(market, "_get_json", lambda url, ttl, **kw: [{"id": n, "name": n} for n in names])
    assert [lg["hardcore"] for lg in market.leagues()] == [False, True, False, True]
    assert market.default_league() == "Conquerors of Wraeclast"
    assert market.league_from_slug("conquerorsofwraeclast") == "Conquerors of Wraeclast"


def test_unreadable_character_link_says_what_to_do(monkeypatch):
    def not_found(url, ttl, **kw):
        request = httpx.Request("GET", url)
        raise httpx.HTTPStatusError("404", request=request, response=httpx.Response(404, request=request))

    monkeypatch.setattr(market, "_get_json", not_found)
    with pytest.raises(codec.CodecError, match="Import Code for Path of Building"):
        codec.resolve("https://poe.ninja/poe2/profile/acc-1234/conquerorsofwraeclast/character/MyChar")


def test_ended_league_falls_back_to_the_current_one(monkeypatch):
    names = ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"]
    monkeypatch.setattr(market, "_get_json", lambda url, ttl, **kw: [{"id": n, "name": n} for n in names])
    service = PoBService(SimpleNamespace())  # no engine needed
    service.source_league = "Forbidden Rites"
    assert service.league() == "Conquerors of Wraeclast"
    service.source_league = "Standard"
    assert service.league() == "Standard"
    assert service.league("Hardcore") == "Hardcore"


@pytest.mark.parametrize(
    ("core", "price", "divine"),
    [
        ({"primary": "divine", "rates": {"exalted": 50, "chaos": 20}}, 2, 2),
        # Priced in exalted orbs: one exalted buys 0.02 divine.
        ({"primary": "exalted", "rates": {"divine": 0.02, "chaos": 0.4}}, 100, 2),
    ],
)
def test_prices_are_converted_to_divine(monkeypatch, core, price, divine):
    data = {"core": core, "lines": [{"name": "Headhunter", "baseType": "Heavy Belt", "primaryValue": price}]}
    monkeypatch.setattr(market, "_get_json", lambda url, ttl, params=None: data)
    result = market.unique_prices("Standard")
    assert result["items"]["Headhunter"]["divine"] == pytest.approx(divine)
    assert result["rates"] == pytest.approx({"exalted": 50, "chaos": 20})


def test_expired_entries_are_revalidated(monkeypatch):
    sent = []

    def fake_get(url, *, params, headers, timeout, follow_redirects):
        sent.append(headers.get("If-None-Match"))
        request = market.httpx.Request("GET", url)
        if headers.get("If-None-Match"):
            return market.httpx.Response(304, request=request)
        return market.httpx.Response(200, json={"a": 1}, headers={"ETag": 'W/"x"'}, request=request)

    monkeypatch.setattr(market.httpx, "get", fake_get)
    monkeypatch.setattr(market, "_cache", {})
    assert [market._get_json("https://example.test/x", ttl=0) for _ in range(2)] == [{"a": 1}, {"a": 1}]
    assert sent == [None, 'W/"x"']


def test_character_url_detection():
    assert market.is_character_url("https://poe.ninja/poe2/builds/forbiddenrites/character/acc-1234/MyChar?i=0")
    assert not market.is_character_url("https://poe.ninja/poe2/pob/1a2b")


def test_character_url_resolution(monkeypatch):
    snapshot = {"url": "forbiddenrites", "name": "Forbidden Rites", "version": "v1", "snapshotName": "fr"}
    index = {"snapshotVersions": [snapshot]}
    xml = "<PathOfBuilding2/>"
    calls = []

    def fake_get(url, ttl, params=None, timeout=20.0):
        calls.append((url, params))
        if url.endswith("index-state"):
            return index
        return {"pathOfBuildingExport": codec.encode_code(xml)}

    monkeypatch.setattr(market, "_get_json", fake_get)
    assert codec.resolve("https://poe.ninja/poe2/builds/forbiddenrites/character/acc-1234/My%20Char") == xml
    assert calls[-1][0].endswith("/poe2/api/builds/v1/character")
    assert calls[-1][1]["name"] == "My Char" and calls[-1][1]["overview"] == "fr"


def test_profile_url_resolution(monkeypatch):
    xml = "<PathOfBuilding2/>"
    calls = []

    def fake_get(url, ttl, params=None, timeout=20.0):
        calls.append(url)
        if url.endswith("economy/leagues"):
            return [{"id": "Forbidden Rites", "name": "Forbidden Rites"}]
        return {"type": "found", "charModel": {"pathOfBuildingExport": codec.encode_code(xml)}}

    monkeypatch.setattr(market, "_get_json", fake_get)
    link = "https://poe.ninja/poe2/profile/Exile-1234/forbiddenrites/character/SomeChar"
    assert market.parse_character_url(link) == ("profile", "forbiddenrites", "Exile-1234", "SomeChar")
    assert codec.resolve(link) == xml
    assert "/poe2/api/profile/characters/Exile-1234/forbiddenrites/SomeChar/model/" in calls[0]
    assert market.character_league(link) == "Forbidden Rites"


def test_trade_searches_stop_at_the_character_level():
    q = market.with_max_level(market.unique_query("Perfidy"), 64)
    assert q["query"]["filters"]["req_filters"]["filters"]["lvl"] == {"max": 64}
    assert market.with_max_level(q, None) is q
    item = {
        "rarity": "Rare",
        "name": "Golem Scalpel",
        "baseType": "Ancestral Sword",
        "typeLine": "Ancestral Sword",
        "ilvl": 81,
        "requirements": [{"name": "[Level]", "values": [["76", 0]]}, {"name": "[Strength|Str]", "values": [["78", 1]]}],
        "explicitMods": ["+11 to Maximum Rage"],
    }
    assert "Requires: Level 76" in market.listing_text(item).splitlines()
