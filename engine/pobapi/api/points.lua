-- points.*: how many passive and ascendancy points the character really has.
--
-- PoB can only estimate passive points: level - 1, plus every quest that gives points in each act the level has
-- passed. Characters often skip one of those quests, and ascendancy points depend on trials PoB knows nothing about.
-- A character imported from the game has spent what it has, so the import records its allocated points ("owned"),
-- and the user can set them too. They are kept in the build file as config inputs, which PoB saves and ignores.
local util = require("pobapi.util")
local session = require("pobapi.session")

local M = { }

local KEYS = { passive = "pobeOwnedPassive", ascendancy = "pobeOwnedAscendancy", level = "pobeOwnedLevel" }

-- Allocated normal and ascendancy points. A weapon set point is spent once for a node in every set, so only the most
-- used set costs points (as PoB counts).
function M._used(b)
	local used, ascUsed, _, _, ws1, ws2, ws3 = b.spec:CountAllocNodes()
	ws1, ws2, ws3 = ws1 or 0, ws2 or 0, ws3 or 0
	return used - (ws1 + ws2 + ws3 - math.max(ws1, ws2, ws3)), ascUsed
end

-- PoB's estimate: level - 1, the quest points of every act the level has passed, and points from items or passives.
local function estimate(b, level)
	local quest = 0
	for _, act in ipairs(b.acts or { }) do
		if (act.level or 1) <= level then
			quest = math.max(quest, act.questPoints or 0)
		end
	end
	local extra = b.calcsTab.mainOutput and b.calcsTab.mainOutput.ExtraPoints or 0
	return math.max(level - 1, 0) + quest + extra
end

-- Kept as text: PoB doesn't save a number input that is 0 (its default), and 0 ascendancy points is worth knowing.
local function owned(b, key)
	return tonumber(b.configTab.input[KEYS[key]])
end

function M._status(b)
	b = b or session.build()
	local level = b.characterLevel or 1
	local used, ascUsed = M._used(b)
	local passive, ascendancy = owned(b, "passive"), owned(b, "ascendancy")
	local atLevel = owned(b, "level") or level
	local res = {
		level = level,
		passive = { used = used, known = passive ~= nil },
		-- Unknown trials: assume every unlocked point is spent, so nothing is ever recommended that may be locked.
		ascendancy = { used = ascUsed, available = ascendancy or ascUsed, known = ascendancy ~= nil },
	}
	if passive then
		-- Levels gained since: one point each (quest points after that aren't known, so they aren't counted).
		res.passive.available = passive + math.max(level - atLevel, 0)
	else
		res.passive.available = estimate(b, level)
		res.passive.estimated = true
	end
	res.passive.free = res.passive.available - used
	res.ascendancy.free = res.ascendancy.available - ascUsed
	return res
end

function M.get()
	return M._status()
end

local function store(b, values)
	for _, set in pairs(b.configTab.configSets or { }) do
		for key, value in pairs(values) do
			set.input[KEYS[key]] = value and tostring(value) or nil
		end
	end
	b.configTab.input = b.configTab.configSets[b.configTab.activeConfigSetId].input
end

-- Set the points the character has. `record` = true takes what is allocated now (after an import from the game);
-- `passive` / `ascendancy` set a number; `clear` = true goes back to PoB's estimate.
function M.set(params)
	local b = session.build()
	if params.clear then
		store(b, { passive = false, ascendancy = false, level = false })
		return M._status(b)
	end
	local used, ascUsed = M._used(b)
	local passive = params.record and used or tonumber(params.passive)
	local ascendancy = params.record and ascUsed or tonumber(params.ascendancy)
	if passive and (passive < 0 or passive > 200) then
		util.fail("Passive points must be between 0 and 200")
	end
	if ascendancy and (ascendancy < 0 or ascendancy > 8) then
		util.fail("Ascendancy points must be between 0 and 8")
	end
	local values = { }
	if passive then
		values.passive, values.level = passive, b.characterLevel or 1
	end
	if ascendancy then
		values.ascendancy = ascendancy
	end
	store(b, values)
	return M._status(b)
end

return M
