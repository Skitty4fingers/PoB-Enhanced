-- power.*: what each passive is worth (the tree heatmap) and what each kind of stat is worth (stat scaling).
-- Everything is measured by PoB's own calculator for the current Config tab, as DPS and EHP percentages.
local util = require("pobapi.util")
local session = require("pobapi.session")
local reference = require("pobapi.api.reference")
local unread = require("pobapi.unread")

local M = { }

local function measurer()
	local b = session.build()
	local calcFunc, baseOutput = b.calcsTab:GetMiscCalculator()
	local base = reference._headline(baseOutput)
	return b, function(override)
		local h = reference._headline(calcFunc(override))
		return reference._pct(base.dps, h.dps), reference._pct(base.ehp, h.ehp)
	end
end

local function round(v, p)
	local m = 10 ^ (p or 2)
	return math.floor(v * m + 0.5) / m
end

-- Every passive's value on its own: what allocating an untaken one adds, and what refunding a taken one costs.
-- Untaken notables and keystones also get the value of the whole path to them (pathDps/pathEhp over `points`).
function M.nodes(params)
	local b, measure = measurer()
	local spec = b.spec
	local maxPath = tonumber(params.maxPath) or 14
	local res = util.array()
	for id, node in pairs(spec.nodes) do
		local usable = node.sd and #node.sd > 0 and not node.isAttribute and node.type ~= "ClassStart"
			and node.type ~= "AscendClassStart" and node.type ~= "Socket" and id < 65536
			and (not node.ascendancyName or node.ascendancyName == spec.curAscendClassName)
		if usable and node.alloc then
			if not reference._isStart(node) then
				local d, e = measure({ removeNodes = { [node] = true } })
				res[#res + 1] = { id = id, taken = true, dps = round(-d), ehp = round(-e), points = 1, unread = unread.lines(node) and true or nil }
			end
		elseif usable and node.path and #node.path > 0 and #node.path <= maxPath then
			local d, e = measure({ addNodes = { [node] = true } })
			local row = { id = id, dps = round(d), ehp = round(e), points = #node.path, unread = unread.lines(node) and true or nil }
			if (node.type == "Notable" or node.type == "Keystone") and #node.path > 1 then
				local set = { }
				for _, n in ipairs(node.path) do set[n] = true end
				row.pathDps, row.pathEhp = measure({ addNodes = set })
				row.pathDps, row.pathEhp = round(row.pathDps), round(row.pathEhp)
			end
			res[#res + 1] = row
		end
	end
	return { nodes = res }
end

-- Stats to try, each at a typical roll. Lines PoB can't parse, or that change nothing, are left out.
local STATS = {
	{ "%d%% increased Damage", 10 },
	{ "%d%% increased Attack Damage", 10 },
	{ "%d%% increased Spell Damage", 10 },
	{ "%d%% increased Physical Damage", 10 },
	{ "%d%% increased Elemental Damage", 10 },
	{ "%d%% increased Fire Damage", 10 },
	{ "%d%% increased Cold Damage", 10 },
	{ "%d%% increased Lightning Damage", 10 },
	{ "%d%% increased Chaos Damage", 10 },
	{ "%d%% increased Melee Damage", 10 },
	{ "%d%% increased Projectile Damage", 10 },
	{ "%d%% increased Area Damage", 10 },
	{ "Minions deal %d%% increased Damage", 10 },
	{ "%d%% increased Attack Speed", 5 },
	{ "%d%% increased Cast Speed", 5 },
	{ "%d%% increased Critical Hit Chance", 20 },
	{ "%d%% increased Critical Damage Bonus", 20 },
	{ "Adds %d to %d Physical Damage to Attacks", 10, 20 },
	{ "Adds %d to %d Fire damage to Attacks", 10, 20 },
	{ "Adds %d to %d Cold damage to Attacks", 10, 20 },
	{ "Adds %d to %d Lightning damage to Attacks", 2, 40 },
	{ "Gain %d%% of Damage as Extra Fire Damage", 5 },
	{ "Gain %d%% of Damage as Extra Cold Damage", 5 },
	{ "Gain %d%% of Damage as Extra Lightning Damage", 5 },
	{ "Damage Penetrates %d%% Elemental Resistances", 5 },
	{ "+%d to Level of all Melee Skills", 1 },
	{ "+%d to Level of all Spell Skills", 1 },
	{ "+%d to Level of all Projectile Skills", 1 },
	{ "+%d to Level of all Minion Skills", 1 },
	{ "+%d to Accuracy Rating", 100 },
	{ "+%d to Strength", 10 },
	{ "+%d to Dexterity", 10 },
	{ "+%d to Intelligence", 10 },
	{ "+%d to maximum Life", 50 },
	{ "%d%% increased maximum Life", 5 },
	{ "+%d to maximum Energy Shield", 50 },
	{ "%d%% increased maximum Energy Shield", 20 },
	{ "+%d to Armour", 100 },
	{ "%d%% increased Armour", 20 },
	{ "+%d to Evasion Rating", 100 },
	{ "%d%% increased Evasion Rating", 20 },
	{ "+%d%% to Fire Resistance", 10 },
	{ "+%d%% to Cold Resistance", 10 },
	{ "+%d%% to Lightning Resistance", 10 },
	{ "+%d%% to Chaos Resistance", 10 },
	{ "+%d%% to all Maximum Elemental Resistances", 1 },
	{ "%d%% increased Block chance", 10 },
}

-- A stand-in passive carrying the given mod lines, for PoB's addNodes override.
local function fakeNode(id, lines)
	local list = new("ModList"):ModList()
	for _, line in ipairs(lines) do
		local mods, extra = modLib.parseMod(line)
		if not mods or extra then
			return nil
		end
		for _, mod in ipairs(mods) do
			list:AddMod(modLib.setSource(mod, "Scaling"))
		end
	end
	return { id = id, type = "Normal", modList = list, sd = lines, allocMode = 0, linked = { }, power = { } }
end

function M.stats()
	local _, measure = measurer()
	local res = util.array()
	for i, stat in ipairs(STATS) do
		local template, a, b = stat[1], stat[2], stat[3]
		local text = b and template:format(a, b) or template:format(a)
		local node = fakeNode(-1000 - i, { text })
		if node then
			local ok, d, e = pcall(measure, { addNodes = { [node] = true } })
			if ok and (math.abs(d) >= 0.01 or math.abs(e) >= 0.01) then
				res[#res + 1] = {
					text = text,
					label = template:gsub("%%d", "#"):gsub("%%%%", "%%"),
					unit = a,
					unitMax = b,
					dpsPercent = round(d, 3),
					ehpPercent = round(e, 3),
				}
			end
		end
	end
	return { stats = res }
end

return M
