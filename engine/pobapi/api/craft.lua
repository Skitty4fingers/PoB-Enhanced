-- craft.*: the mod pool of a base, for building an item by hand (the web UI's item crafter).
local util = require("pobapi.util")

local M = { }

local function findBase(name)
	for _, base in pairs(data.itemBases) do
		if base.name == name and not base.hidden then
			return base
		end
	end
	for _, base in pairs(data.itemBases) do
		if base.name == name then
			return base
		end
	end
end

-- Every prefix and suffix family that can roll on `base` at `itemLevel`, with all its tiers (best first).
function M.mods(params)
	local name = util.require(params, "base", "string")
	local base = findBase(name)
	if not base then
		util.fail("Unknown base: " .. name)
	end
	local itemLevel = math.min(math.max(tonumber(params.itemLevel) or 82, 1), 100)
	local probe = new("Item"):Item("Rarity: RARE\nProbe\n" .. name .. "\nItem Level: " .. itemLevel)
	local families = { }
	for id, mod in pairs(probe.affixes or data.itemMods.Item) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and mod[1] and (mod.level or 0) <= itemLevel
			and probe:GetModSpawnWeight(mod) > 0 then
			local key = mod.type .. "|" .. (mod.group or id)
			local fam = families[key]
			if not fam then
				fam = { type = mod.type, family = mod.group or id, tiers = { } }
				families[key] = fam
			end
			local lines = util.array()
			for _, l in ipairs(mod) do lines[#lines + 1] = l end
			fam.tiers[#fam.tiers + 1] = { id = id, level = mod.level or 0, affix = mod.affix, lines = lines }
		end
	end
	local res = util.array()
	for _, fam in pairs(families) do
		table.sort(fam.tiers, function(a, b) return a.level > b.level end)
		for i, tier in ipairs(fam.tiers) do tier.tier = i end
		fam.tiers = util.array(fam.tiers)
		res[#res + 1] = fam
	end
	table.sort(res, function(a, b)
		if a.type ~= b.type then return a.type < b.type end
		return a.tiers[1].lines[1] < b.tiers[1].lines[1]
	end)
	local implicits = util.array()
	for line in (base.implicit or ""):gmatch("[^\n]+") do implicits[#implicits + 1] = line end
	return {
		base = { name = base.name, type = base.type, subType = base.subType, level = base.req and base.req.level, implicits = implicits },
		itemLevel = itemLevel,
		families = res,
	}
end

return M
