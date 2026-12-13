-- reforge.*: Path of Exile 2 1.0 reforging. A Forgemark material replaces one modifier of a rare item; the Reforging
-- Bench turns the mark into a random new modifier that is fractured (locked for good). An item is reforged once.
-- Advises which modifiers to mark: what each one is worth in this build against what could roll in its place.
-- PoB has no 1.0 spawn weights (every weight is 0 or 1), so each tier that can roll counts as equally likely.
local util = require("pobapi.util")
local session = require("pobapi.session")
local gear = require("pobapi.api.gear")

local M = { }

local MIN_GAIN = 0.25 -- percent: below this a mark isn't worth an item's only reforge
local MIN_SHARE = 0.25 -- and the average gain must be at least this share of what the modifier gives now
local DEFAULT_ITEM_LEVEL = 82
local UPGRADE_MAX_LEVEL = 35
local BLOODMARK_LEVEL = 65

-- Forgemark materials per kind of item, cheapest first. maxItemLevel: the basic ones stop at 64. modLevel: lowest
-- modifier level that can roll (the same floors as Greater and Perfect Exalted Orbs).
local MATERIALS = {
	weapon = {
		{ name = "Crimson Iron", mark = "Forgemark", modLevel = 0, maxItemLevel = 64 },
		{ name = "Sanguine Iron", mark = "Greater Forgemark", modLevel = 35 },
		{ name = "Sovereign Iron", mark = "Perfect Forgemark", modLevel = 50 },
	},
	armour = {
		{ name = "Scarlet Hide", mark = "Forgemark", modLevel = 0, maxItemLevel = 64 },
		{ name = "Incurable Hide", mark = "Greater Forgemark", modLevel = 35 },
		{ name = "Undying Hide", mark = "Perfect Forgemark", modLevel = 50 },
	},
	jewellery = {
		{ name = "Vermilion Gold", mark = "Forgemark", modLevel = 0, maxItemLevel = 64 },
		{ name = "Auric Gold", mark = "Greater Forgemark", modLevel = 35 },
		{ name = "Eternal Gold", mark = "Perfect Forgemark", modLevel = 50 },
	},
	jewel = {
		{ name = "Raw Bloodstone", mark = "Forgemark", modLevel = 0 },
	},
}
local UPGRADERS = { weapon = "Crimson Copper", armour = "Crimson Leather", jewellery = "Crimson Silver" }

local function kindOf(item)
	local base = item.base
	if base.type == "Jewel" then
		return "jewel"
	elseif base.type == "Amulet" or base.type == "Ring" then
		return "jewellery"
	elseif base.type == "Quiver" or item:GetPrimarySlot() == "Weapon 1" then -- wands and staves have no weapon stats
		return "weapon"
	elseif base.armour or base.type == "Belt" or base.type == "Focus" or base.type == "Shield" then
		return "armour"
	end
end

-- Bloodvials replace one suffix with a Bloodforged modifier. PoB has no data for those, so they are only named.
local function bloodvials(item, kind)
	local t = item.base.type
	if kind == "jewel" then return util.array({ "Bloodstone of Sevira" }) end
	if t == "Quiver" then return util.array() end
	if kind == "weapon" then return util.array({ "Bloodvial of Komaki" }) end
	if t == "Belt" then return util.array({ "Bloodvial of Sevira" }) end
	if t == "Amulet" then return util.array({ "Bloodvial of Rithva", "Bloodvial of Sevira" }) end
	if t == "Ring" then return util.array({ "Bloodvial of Rithva" }) end
	return util.array({ "Bloodvial of Eldra" })
end

local function groupOf(id, mod)
	return mod.group or id
end

-- "+(5-8) to Strength" -> "+# to strength": the line without its numbers.
local function pattern(line)
	return (line:gsub("%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("%-?[%d%.]*%d", "#"):gsub("%+#", "#"):lower())
end

-- Average of each number in a mod line: "(5-8)" counts as 6.5.
local function averages(line)
	local res = { }
	line = line:gsub("%((%-?[%d%.]+)%-(%-?[%d%.]+)%)", function(a, c)
		res[#res + 1] = { low = math.min(tonumber(a), tonumber(c)), high = math.max(tonumber(a), tonumber(c)) }
		return ""
	end)
	if #res == 0 then
		for n in line:gmatch("%d[%d%.]*") do
			local v = tonumber(n)
			if v then res[#res + 1] = { low = v, high = v } end
		end
	end
	return res
end

local function meanOf(mod)
	local first = averages(mod[1])[1]
	return first and (first.low + first.high) / 2 or nil
end

local function rolledLine(line, range)
	return itemLib.applyRange(line, range, 1)
end

-- Every normal modifier that can roll on the item, by affix type. Both lists keep PoB's mod ids.
local function poolOf(item)
	local pool = { }
	local source = item.base.type == "Jewel" and data.itemMods.Jewel or data.itemMods.Item
	for id, mod in pairs(source) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and mod[1] and item:GetModSpawnWeight(mod) > 0 then
			pool[#pool + 1] = { id = id, mod = mod, type = mod.type, group = groupOf(id, mod), level = mod.level or 0 }
		end
	end
	table.sort(pool, function(a, c)
		if a.level ~= c.level then return a.level > c.level end
		return a.id < c.id
	end)
	return pool
end

-- How well the numbers of an item line fit a mod line's range: 0 inside, otherwise the relative distance.
local function distance(line, modLine)
	local want = averages(modLine)
	local have = averages(rolledLine(line, 0.5))
	local total = 0
	for i, r in ipairs(want) do
		local v = have[i] and have[i].low or 0
		if v < r.low then
			total = total + (r.low - v) / math.max(1, r.low)
		elseif v > r.high then
			total = total + (v - r.high) / math.max(1, r.high)
		end
	end
	return total
end

-- Modifiers an item can carry without rolling them: desecrated, essence and other special ones.
local widePool
local function specialMods()
	if not widePool then
		widePool = { }
		for _, source in ipairs({ data.itemMods.Desecrated, data.itemMods.Item }) do
			for id, mod in pairs(source) do
				if (mod.type == "Prefix" or mod.type == "Suffix") and mod[1] then
					widePool[#widePool + 1] = { id = id, mod = mod, type = mod.type, group = groupOf(id, mod), level = mod.level or 0 }
				end
			end
		end
		table.sort(widePool, function(a, c) return a.id < c.id end)
	end
	return widePool
end

-- Match an item's explicit lines to affixes: multi-line mods first, then single lines, best-fitting tier each. Lines no
-- normal modifier explains are looked up among the special ones, so they still count as a prefix or suffix.
local function identify(item, pool, itemLevel)
	local lines = { }
	for i, l in ipairs(item.explicitModLines or { }) do
		if l.line and l.line ~= "" then
			lines[#lines + 1] = { index = i, text = util.strip(rolledLine(l.line, l.range or 0.5)), source = l }
		end
	end
	for _, l in ipairs(lines) do l.pattern = pattern(l.text) end
	local affixes = util.array()
	local function match(size, source)
		for _, first in ipairs(lines) do
			if not first.taken then
				local best
				for _, p in ipairs(source) do
					if #p.mod == size and p.level <= itemLevel and not (best and best.fit == 0) then
						local used, fit = { }, 0
						for _, modLine in ipairs(p.mod) do
							local want, found = pattern(modLine), nil
							for _, l in ipairs(lines) do
								if not l.taken and not used[l] and l.pattern == want then
									found = l
									break
								end
							end
							if not found then
								used = nil
								break
							end
							used[found] = true
							fit = fit + distance(found.text, modLine)
						end
						if used and used[first] and (not best or fit < best.fit) then
							best = { p = p, used = used, fit = fit }
						end
					end
				end
				-- A poorly fitting multi-line match is really two separate mods.
				if best and (size == 1 or best.fit < 0.05) then
					local affix = { id = best.p.id, type = best.p.type, group = best.p.group, level = best.p.level,
						name = best.p.mod.affix, lines = { }, indexes = util.array() }
					for _, l in ipairs(lines) do
						if best.used[l] then
							l.taken = true
							affix.lines[#affix.lines + 1] = l
							affix.indexes[#affix.indexes + 1] = l.index
						end
					end
					affixes[#affixes + 1] = affix
				end
			end
		end
	end
	for size = 4, 1, -1 do match(size, pool) end
	for size = 4, 1, -1 do match(size, specialMods()) end
	for _, l in ipairs(lines) do
		if not l.taken then
			affixes[#affixes + 1] = { lines = { l }, indexes = util.array({ l.index }), marked = l.text:find("Forgemark") ~= nil
				or l.text:find("Bloodmark") ~= nil or nil }
		end
	end
	table.sort(affixes, function(a, c) return a.indexes[1] < c.indexes[1] end)
	return affixes
end

local function rebuilt(item, change)
	local copy = new("Item"):Item(item:BuildRaw())
	change(copy.explicitModLines)
	copy:BuildAndParseRaw()
	copy:BuildModList()
	return copy
end

local function without(item, indexes)
	return rebuilt(item, function(lines)
		for i = #indexes, 1, -1 do table.remove(lines, indexes[i]) end
	end)
end

local function with(item, p, range)
	return rebuilt(item, function(lines)
		for _, l in ipairs(p.mod) do
			lines[#lines + 1] = { line = rolledLine(l, range), modList = { }, modTags = { } }
		end
	end)
end

local function describeMod(p, range)
	local lines = util.array()
	for _, l in ipairs(p.mod) do lines[#lines + 1] = util.strip(rolledLine(l, range or 0.5)) end
	return lines
end

-- Why an item can't be reforged, or nil.
local function blocked(item)
	if item.rarity ~= "RARE" then
		return "Only rare items can be reforged"
	elseif item.corrupted then
		return "Corrupted items can't be changed"
	elseif item.mirrored then
		return "Mirrored items can't be changed"
	end
	for _, l in ipairs(item.explicitModLines or { }) do
		if l.fractured then
			return "It already has a fractured modifier, and an item can only be reforged once"
		end
	end
end

local function limitOf(item)
	return item.base.type == "Jewel" and 2 or 3
end

-- What can roll when `affix` is marked: no group the rest of the item already has, and only a type with a free slot.
local function outcomes(pool, affixes, affix, limit, itemLevel, modLevel)
	local counts, groups, unknown = { Prefix = 0, Suffix = 0 }, { }, false
	for _, other in ipairs(affixes) do
		if other ~= affix and other.type then
			counts[other.type] = counts[other.type] + 1
			groups[other.group] = true
		elseif not other.type then
			unknown = true -- could fill either kind of slot
		end
	end
	local res = { }
	for _, p in ipairs(pool) do
		if p.level <= itemLevel and p.level >= modLevel and not groups[p.group]
			and (p.type == affix.type or (not unknown and counts[p.type] < limit)) then
			res[#res + 1] = p
		end
	end
	return res
end

-- A small generator of our own, so the same build always gets the same answer.
local function randomizer()
	local seed = 12345
	return function(n)
		seed = (seed * 16807) % 2147483647
		return seed % n + 1
	end
end

-- Reforge all `marks` together many times: they share the item's groups and free slots, so two marks can't both land the
-- same modifier. marks = { { affix, worth, rolls = { { p, gain } } } }. Returns the average gain and the share of
-- results better than the item now.
local function simulate(affixes, marks, limit)
	local TRIES = 2000
	local random = randomizer()
	local marked = { }
	for _, m in ipairs(marks) do marked[m.affix] = true end
	local total, wins = 0, 0
	for _ = 1, TRIES do
		local counts, groups, unknown, sum = { Prefix = 0, Suffix = 0 }, { }, false, 0
		for _, affix in ipairs(affixes) do
			if affix.type then
				counts[affix.type] = counts[affix.type] + 1
				if not marked[affix] then groups[affix.group] = true end
			else
				unknown = true
			end
		end
		for _, m in ipairs(marks) do
			counts[m.affix.type] = counts[m.affix.type] - 1
			local landed
			for _ = 1, 40 do
				local roll = m.rolls[random(#m.rolls)]
				local p = roll.p
				if not groups[p.group] and (p.type == m.affix.type or (not unknown and counts[p.type] < limit)) then
					landed = roll
					break
				end
			end
			if landed then
				groups[landed.p.group] = true
				counts[landed.p.type] = counts[landed.p.type] + 1
				sum = sum + landed.gain
			end
		end
		total = total + sum
		if sum > 0.05 then wins = wins + 1 end
	end
	return total / TRIES, wins / TRIES
end

local function analyse(b, slotName, item, metric)
	local calcFunc, baseOutput, measure = gear._measurer(b, metric)
	local kind = kindOf(item)
	local itemLevel = item.itemLevel or DEFAULT_ITEM_LEVEL
	local res = {
		slot = slotName,
		metric = metric,
		item = { name = item.name, rarity = item.rarity, baseName = item.baseName },
		itemLevel = itemLevel,
		itemLevelAssumed = not item.itemLevel or nil,
	}
	if not kind then
		res.blocked = "Reforging works on weapons, quivers, armour, belts, amulets, rings and jewels"
		return res
	end
	res.blocked = blocked(item)
	if res.blocked then
		return res
	end

	local function score(candidate)
		return measure(calcFunc({ repSlotName = slotName, repItem = candidate }))
	end
	-- Measure against the item rebuilt the same way, so a rebuild difference never looks like a gain.
	local control = score(rebuilt(item, function() end)).score
	local pool = poolOf(item)
	local affixes = identify(item, pool, itemLevel)
	local limit = limitOf(item)

	-- Worth of a modifier at an average roll. One measurement per family and affix type, at its best tier; lower tiers
	-- scale with their numbers.
	local family = { }
	local unmeasured = 0
	for _, p in ipairs(pool) do
		if p.level <= itemLevel then
			local key = p.type .. "|" .. p.group .. "|" .. pattern(p.mod[1])
			local f = family[key]
			if not f then
				local r = score(with(item, p, 0.5))
				local readable = true
				for _, l in ipairs(p.mod) do
					local list, extra = modLib.parseMod(rolledLine(l, 0.5))
					if not list or extra then readable = false end
				end
				f = { score = r.score - control, mean = meanOf(p.mod), top = p, readable = readable }
				family[key] = f
			end
			local mean = meanOf(p.mod)
			p.score = f.mean and mean and f.mean ~= 0 and f.score * mean / f.mean or f.score
			p.readable = f.readable
			if not f.readable then unmeasured = unmeasured + 1 end
		end
	end

	local materials = util.array()
	for _, m in ipairs(MATERIALS[kind]) do
		local usable = (not m.maxItemLevel or itemLevel <= m.maxItemLevel) and itemLevel >= m.modLevel
		materials[#materials + 1] = { name = m.name, mark = m.mark, modLevel = m.modLevel, maxItemLevel = m.maxItemLevel, usable = usable }
	end

	local rows, rolls = util.array(), { }
	for _, affix in ipairs(affixes) do
		local row = { indexes = affix.indexes, lines = util.array(), type = affix.type, tierLevel = affix.level, marked = affix.marked }
		for _, l in ipairs(affix.lines) do row.lines[#row.lines + 1] = l.text end
		if not affix.type then
			if not affix.marked then
				row.worth = control - score(without(item, affix.indexes)).score
			end
			row.note = affix.marked and "Marked already: the Reforging Bench turns it into a random modifier"
				or "Not a normal modifier of this base, so its odds can't be worked out"
		else
			local out = calcFunc({ repSlotName = slotName, repItem = without(item, affix.indexes) })
			local r = measure(out)
			row.worth = control - r.score
			row.worthDps, row.worthEhp = -r.dpsPercent, -r.ehpPercent
			local broken = require("pobapi.api.budget")._brokenRequirements(baseOutput, out)
			row.requirement = broken[1] and broken[1].attribute or nil
			local own
			for _, p in ipairs(pool) do
				if p.id == affix.id then own = p end
			end
			row.options = util.array()
			for _, m in ipairs(materials) do
				if m.usable then
					local list = outcomes(pool, affixes, affix, limit, itemLevel, m.modLevel)
					local total, better, ranked = 0, 0, { }
					for _, p in ipairs(list) do
						local value = p.score
						-- Another tier of the same line: scale what the line is worth now, since a cap (a resistance at
						-- 75%) hides the value of a second copy.
						if p.group == affix.group and own and meanOf(own.mod) and meanOf(p.mod) and meanOf(own.mod) ~= 0 then
							value = math.max(value, row.worth * meanOf(p.mod) / meanOf(own.mod))
						end
						local gain = value - row.worth
						total = total + gain
						if gain > 0.05 then better = better + 1 end
						ranked[#ranked + 1] = { p = p, gain = gain }
					end
					if #list > 0 then
						rolls[row] = rolls[row] or { affix = affix, byMaterial = { } }
						rolls[row].byMaterial[m.name] = ranked
						table.sort(ranked, function(a, c)
							if a.gain ~= c.gain then return a.gain > c.gain end
							return a.p.id < c.p.id
						end)
						local best, seen = util.array(), { }
						for _, o in ipairs(ranked) do
							if #best >= 4 or o.gain <= 0.05 then break end
							if not seen[o.p.group] then
								seen[o.p.group] = true
								best[#best + 1] = { id = o.p.id, type = o.p.type, lines = describeMod(o.p), gain = o.gain, tierLevel = o.p.level }
							end
						end
						row.options[#row.options + 1] = { material = m.name, mark = m.mark, average = total / #list,
							better = better / #list, outcomes = #list, worst = ranked[#ranked].gain, best = best }
					end
				end
			end
			-- Upgrading Forgemarks: one tier up instead of a random modifier, on low-level items only.
			if UPGRADERS[kind] and itemLevel <= UPGRADE_MAX_LEVEL and own then
				local nextTier
				for _, p in ipairs(pool) do -- highest level first
					if p.group == own.group and p.type == own.type and pattern(p.mod[1]) == pattern(own.mod[1])
						and p.level > own.level and p.level <= itemLevel then
						nextTier = p
					end
				end
				if nextTier then
					row.upgrade = { material = UPGRADERS[kind], id = nextTier.id, lines = describeMod(nextTier),
						gain = (meanOf(own.mod) and meanOf(own.mod) ~= 0 and meanOf(nextTier.mod))
							and row.worth * (meanOf(nextTier.mod) / meanOf(own.mod) - 1) or 0 }
				end
			end
		end
		rows[#rows + 1] = row
	end

	-- Recommendation: the cheapest material that gets close to the best result, on every modifier it improves on average. A modifier that
	-- keeps an attribute requirement met is never offered.
	local picks, marks, total, better = util.array(), { }, 0, 0
	local offers = { }
	for i, row in ipairs(rows) do
		local top
		for _, o in ipairs(row.options or { }) do
			if not top or o.average > top.average then top = o end
		end
		-- A stronger material that adds next to nothing isn't worth its price: take the first one close to the best.
		for _, o in ipairs(top and top.average > 0 and row.options or { }) do
			if o.average >= top.average * 0.9 then
				top = o
				break
			end
		end
		row.best = top and top.material or nil
		if top and not row.requirement and top.average >= math.max(MIN_GAIN, row.worth * MIN_SHARE) then
			offers[#offers + 1] = { row = i, lines = row.lines, type = row.type, material = top.material, mark = top.mark,
				average = top.average, better = top.better, worst = top.worst, worth = row.worth, best = top.best }
		end
	end
	table.sort(offers, function(a, c)
		if a.average ~= c.average then return a.average > c.average end
		return a.row < c.row
	end)
	-- Add marks one at a time and keep each only if the whole reforge gets better with it.
	for _, offer in ipairs(offers) do
		local roll = rolls[rows[offer.row]]
		marks[#marks + 1] = { affix = roll.affix, rolls = roll.byMaterial[offer.material] }
		local average, chance = simulate(affixes, marks, limit)
		if average - total >= math.max(MIN_GAIN, offer.worth * MIN_SHARE) then
			total, better = average, chance
			picks[#picks + 1] = offer
		else
			table.remove(marks)
		end
	end
	res.kind = kind
	res.materials = materials
	res.mods = rows
	res.recommended = picks
	res.gain = total
	res.better = #picks > 0 and better or nil
	res.unmeasured = unmeasured > 0 and unmeasured or nil
	if itemLevel >= BLOODMARK_LEVEL then
		res.bloodvials = bloodvials(item, kind)
	end

	-- The Forgemaster's Bench (three rares of one base -> a new one): how often a fresh four-modifier rare beats this one.
	local current = 0
	for _, row in ipairs(rows) do current = current + (row.worth or 0) end
	local eligible = { }
	for _, p in ipairs(pool) do
		if p.level <= itemLevel then eligible[#eligible + 1] = p end
	end
	if #eligible > 0 then
		local random = randomizer()
		local wins, TRIES = 0, 3000
		for _ = 1, TRIES do
			local counts, used, sum, placed, guard = { Prefix = 0, Suffix = 0 }, { }, 0, 0, 0
			while placed < 4 and guard < 60 do
				guard = guard + 1
				local p = eligible[random(#eligible)]
				if not used[p.group] and counts[p.type] < limit then
					used[p.group] = true
					counts[p.type] = counts[p.type] + 1
					sum = sum + p.score
					placed = placed + 1
				end
			end
			if sum > current then wins = wins + 1 end
		end
		res.recycle = { chance = wins / TRIES, baseName = item.baseName }
	end
	return res
end

local function wornItem(b, slotName)
	local slot = b.itemsTab.slots[slotName]
	if not slot then
		util.fail("Unknown slot: " .. tostring(slotName))
	end
	local item = b.itemsTab.items[slot.selItemId]
	if not item or not item.base then
		util.fail("Nothing is equipped in " .. slotName)
	end
	return item, slot
end

-- Slots whose item could be reforged at all (the overview skips the others cheaply).
function M.slots()
	local b = session.build()
	local res = util.array()
	for _, s in ipairs(gear.slots()) do
		local item = s.item and wornItem(b, s.slot)
		if item and kindOf(item) then
			res[#res + 1] = { slot = s.slot, jewel = s.jewel, item = s.item, blocked = blocked(item) }
		end
	end
	return res
end

-- One slot in full. `text` analyses a pasted item instead of the one worn; `slot` is then optional.
function M.advise(params)
	local b = session.build()
	local slotName, item = params.slot, nil
	if params.text then
		item = new("Item"):Item(params.text)
		if not item.base then
			util.fail("Could not parse item (unknown base type). Paste the full item text copied from the game (Ctrl+C).")
		end
		item:NormaliseQuality()
		item:BuildModList()
		slotName = require("pobapi.api.budget")._slotFor(b, item, slotName)[1]
		if not b.itemsTab:IsItemValidForSlot(item, slotName) then
			util.fail(("%s doesn't fit %s"):format(item.name, slotName))
		end
	else
		slotName = util.require(params, "slot", "string")
		item = wornItem(b, slotName)
	end
	return analyse(b, slotName, item, gear._metricOf(params))
end

-- Try an outcome on the worn item: changes = { { indexes = { line numbers }, id = new mod } }, all in one reforge. The new
-- lines are fractured, rolled at `range` (0-1, default average).
function M.apply(params)
	local b = session.build()
	local slotName = util.require(params, "slot", "string")
	local changes = util.require(params, "changes", "table")
	local item, slot = wornItem(b, slotName)
	local reason = not kindOf(item) and "This item can't be reforged" or blocked(item)
	if reason then
		util.fail(reason)
	elseif #changes == 0 then
		util.fail("changes must list at least one modifier to replace")
	end
	local itemLevel = item.itemLevel or DEFAULT_ITEM_LEVEL
	local pool = poolOf(item)
	local affixes = identify(item, pool, itemLevel)
	local byIndex = { }
	for _, affix in ipairs(affixes) do byIndex[affix.indexes[1]] = affix end
	local drop, add = { }, { }
	for _, change in ipairs(changes) do
		local affix = byIndex[tonumber((change.indexes or { })[1]) or 0]
		if not affix or not affix.type or affix.replaced then
			util.fail("No such modifier on " .. item.name)
		end
		local chosen
		for _, p in ipairs(outcomes(pool, affixes, affix, limitOf(item), itemLevel, 0)) do
			if p.id == change.id then chosen = p end
		end
		if not chosen then
			util.fail(("%s can't roll there"):format(tostring(change.id)))
		end
		for _, i in ipairs(affix.indexes) do drop[i] = true end
		affix.replaced = true
		affix.type, affix.group = chosen.type, chosen.group
		add[#add + 1] = { p = chosen, range = math.min(math.max(tonumber(change.range) or 0.5, 0), 1) }
	end
	local reforged = rebuilt(item, function(lines)
		for i = #lines, 1, -1 do
			if drop[i] then table.remove(lines, i) end
		end
		for _, a in ipairs(add) do
			for _, l in ipairs(a.p.mod) do
				lines[#lines + 1] = { line = rolledLine(l, a.range), fractured = true, modList = { }, modTags = { } }
			end
		end
	end)
	return require("pobapi.api.items").equip({ text = reforged:BuildRaw(), slot = slot.slotName })
end

return M
