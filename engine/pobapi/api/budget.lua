-- budget.*: Spirit and totem budget, effective DPS across all totems, and "check before you buy" item verdicts.
--
-- Why this exists: PoB reports a totem skill's DPS per totem, reserves Ancestral Bond's "75 Spirit per totem" only
-- once (per skill instance), and does not parse "Your Totem Limit is doubled". A weapon that drops Spirit can
-- therefore cost totems without PoB showing any damage loss. Everything here works from PoB's own outputs.
local util = require("pobapi.util")
local session = require("pobapi.session")

local M = { }

local doublingParsed
-- True when PoB itself applies "Your Totem Limit is doubled" (then we must not double again).
local function doublingHandledByPoB()
	if doublingParsed == nil then
		local list = modLib.parseMod("Your Totem Limit is doubled")
		doublingParsed = type(list) == "table" and #list > 0
	end
	return doublingParsed
end

-- How a totem skill's limit is made up: `extra` is the BASE ActiveTotemLimit from sources other than skill gems
-- (passives, ascendancy, items), and `overridden` is set when a gem OVERRIDEs the limit. Spell Totem's data does
-- that (a fixed 2, "Should fix to take from active part of gem"), which drops every extra such as Oracle's
-- Unnamed Heartwood (+1 to maximum number of Summoned Totems).
local function totemLimitParts(skill)
	local res = { extra = 0 }
	if not skill.skillModList or not skill.skillCfg then
		return res
	end
	res.overridden = skill.skillModList:Override(skill.skillCfg, "ActiveTotemLimit", "ActiveBallistaLimit") ~= nil or nil
	for _, row in ipairs(skill.skillModList:Tabulate("BASE", skill.skillCfg, "ActiveTotemLimit", "ActiveBallistaLimit")) do
		local source = row.mod and row.mod.source or ""
		if not source:match("^Skill:") then
			res.extra = res.extra + (row.value or 0)
		end
	end
	return res
end

-- Per-build facts that what-if outputs don't carry: Spirit cost per totem and how PoB counted it.
function M._context(b)
	b = b or session.build()
	local env = b.calcsTab.mainEnv
	local ctx = { ancestralBond = false, cost = nil, pobCount = 1, skills = { }, totemGroups = { }, totemLimits = { }, mainGroup = b.mainSocketGroup }
	if not env or not env.player then
		return ctx
	end
	-- Socket groups whose skills are cast by totems (PoB reports a totem limit for every main skill).
	local groupIndex = { }
	for i, group in ipairs(b.skillsTab.socketGroupList) do
		groupIndex[group] = i
	end
	ctx.ancestralBond = env.player.modDB:Flag(nil, "AncestralBond") or false
	ctx.configuredTotems = env.configInput and tonumber(env.configInput.TotemsSummoned) or nil
	for _, skill in ipairs(env.player.activeSkillList or { }) do
		local gi = skill.socketGroup and groupIndex[skill.socketGroup]
		if gi and ((skill.skillFlags and skill.skillFlags.totem) or (skill.skillTypes and skill.skillTypes[SkillType.SummonsTotem])) then
			ctx.totemGroups[gi] = true
		end
		if gi then
			-- A meta gem's group holds the totem (Spell Totem) and the skill it casts (Grim Pillars); the override
			-- sits on the cast skill, which is not flagged as a totem skill itself.
			local parts, seen = totemLimitParts(skill), ctx.totemLimits[gi]
			if seen then
				parts.overridden = parts.overridden or seen.overridden
				parts.extra = math.max(parts.extra, seen.extra)
			end
			ctx.totemLimits[gi] = parts
		end
		local reserved = skill.skillData and skill.skillData.SpiritReservedBase
		if reserved and reserved > 0 then
			local name = skill.activeEffect and skill.activeEffect.grantedEffect and skill.activeEffect.grantedEffect.name or "?"
			local count = skill.activeEffect and skill.activeEffect.srcInstance and skill.activeEffect.srcInstance.count or 1
			local isTotem = skill.skillTypes and skill.skillTypes[SkillType.SummonsTotem] and ctx.ancestralBond
			ctx.skills[#ctx.skills + 1] = { name = name, spirit = reserved, totem = isTotem or nil }
			if isTotem then
				ctx.cost = math.max(ctx.cost or 0, reserved / math.max(count, 1))
				ctx.pobCount = math.max(count, 1)
			end
		end
	end
	return ctx
end

-- Spirit and totems for one calc output (base or what-if); `group` is the main socket group it was calculated for.
function M._summarize(output, ctx, group)
	local res = {
		spirit = output.Spirit or 0,
		unreserved = output.SpiritUnreserved or 0,
	}
	res.reserved = res.spirit - res.unreserved
	local limit = output.ActiveTotemLimit
	group = group or ctx.mainGroup
	if limit and limit > 0 and ctx.totemGroups[group] then
		-- Split the limit into the skill's own base and the extras (passives, ascendancy, items). An OVERRIDE
		-- (Spell Totem) hides the extras from PoB's number, so they are added back here.
		local parts = ctx.totemLimits[group] or { extra = 0 }
		local extra = parts.extra or 0
		local base = parts.overridden and limit or math.max(limit - extra, 0)
		local cap = base + extra
		if ctx.ancestralBond and not doublingHandledByPoB() then
			-- "Your Totem Limit is doubled" doubles the whole limit: Spell Totem (2) with Unnamed Heartwood (+1)
			-- and Ancestral Bond places 6 = (2 + 1) x 2.
			cap = cap * 2
		end
		-- Config "# of Summoned Totems" may say more than PoB works out (e.g. mods it does not parse), and fewer.
		local wanted = cap
		if ctx.configuredTotems and ctx.configuredTotems > 0 then
			wanted = ctx.configuredTotems
			cap = math.max(cap, wanted)
		end
		res.totemCap = cap
		res.totems = wanted
		if ctx.cost and ctx.cost > 0 then
			-- PoB already subtracted one totem's worth (pobCount); add it back and divide by the per-totem cost.
			local affordable = math.floor((res.unreserved + ctx.cost * ctx.pobCount) / ctx.cost + 1e-9)
			res.totemCost = ctx.cost
			res.totemsAffordable = math.max(0, affordable)
			res.totems = math.min(wanted, res.totemsAffordable)
			res.spiritLimited = res.totemsAffordable < wanted or nil
		end
		res.perTotemDps = math.max(output.TotalDPS or 0, output.CombinedDPS or 0)
	end
	if res.unreserved < 0 then
		res.spiritShort = -res.unreserved
	end
	return res
end

-- Main-skill DPS counting every totem you can actually keep up (unchanged for non-totem skills and Full DPS).
function M._effectiveDps(output, summary)
	local full = output.FullDPS or 0
	if full > 0 then
		return full
	end
	local dps = math.max(output.TotalDPS or 0, output.CombinedDPS or 0)
	if summary.totems then
		dps = dps * summary.totems
	end
	return dps
end

-- Does `item` itself grant the skill an item-granted socket group holds? (Replacing Sacred Flame with another item
-- that also grants Purity of Fire keeps Purity of Fire.)
function M._itemGrants(item, group)
	local id = group.gemList and group.gemList[1] and group.gemList[1].skillId
	if not (item and id) then
		return false
	end
	for _, granted in ipairs(item.grantedSkills or { }) do
		if granted.skillId == id then
			return true
		end
	end
	return false
end

-- Run fn with the skills granted by the item in `slotName` switched off: they disappear when that item is replaced
-- (e.g. Sacred Flame's Purity of Fire), but PoB's what-if calculator keeps them unless told otherwise. Skills the
-- replacement `newItem` grants as well stay on.
function M._withoutGrantedSkills(b, slotName, fn, newItem)
	local disabled = { }
	for _, group in ipairs(b.skillsTab.socketGroupList) do
		if group.sourceItem and group.slot == slotName and group.enabled ~= false and not M._itemGrants(newItem, group) then
			group.enabled = false
			disabled[#disabled + 1] = group
		end
	end
	local ok, res = pcall(fn)
	for _, group in ipairs(disabled) do
		group.enabled = true
	end
	if not ok then
		error(res, 0)
	end
	return res
end

-- A misc calculator whose item replacements also drop the replaced item's granted skills.
function M._calculator(b)
	local rawCalc, baseOutput = b.calcsTab:GetMiscCalculator()
	local function calc(override, ...)
		if override and override.repSlotName and override.repItem then
			local args = { ... }
			return M._withoutGrantedSkills(b, override.repSlotName, function() return rawCalc(override, unpack(args)) end, override.repItem)
		end
		return rawCalc(override, ...)
	end
	return calc, baseOutput
end

local ATTRIBUTES = { Str = "Strength", Dex = "Dexterity", Int = "Intelligence" }

-- Attributes that fall below what gear and gems need in `out` (they were met in `base`).
function M._brokenRequirements(base, out)
	local res = util.array()
	for short, long in pairs(ATTRIBUTES) do
		if (base[short] or 0) >= (base["Req" .. short] or 0) and (out[short] or 0) < (out["Req" .. short] or 0) then
			res[#res + 1] = { attribute = long, have = out[short] or 0, need = out["Req" .. short] or 0 }
		end
	end
	return res
end

-- Before/after budget for a what-if, with plain-language warnings.
function M._compare(baseOutput, newOutput, ctx)
	ctx = ctx or M._context()
	local before, after = M._summarize(baseOutput, ctx), M._summarize(newOutput, ctx)
	local res = {
		before = before,
		after = after,
		effectiveBefore = M._effectiveDps(baseOutput, before),
		effectiveAfter = M._effectiveDps(newOutput, after),
		warnings = util.array(),
	}
	if before.totems and after.totems and after.totems < before.totems then
		res.warnings[#res.warnings + 1] = ("Totems %d → %d: Spirit %d → %d (each totem reserves %d Spirit)"):format(
			before.totems, after.totems, before.spirit, after.spirit, after.totemCost or ctx.cost or 0)
	end
	if after.spiritShort and not before.spiritShort then
		res.warnings[#res.warnings + 1] = ("Spirit short by %d: some reserving skills would switch off"):format(after.spiritShort)
	end
	for _, r in ipairs(M._brokenRequirements(baseOutput, newOutput)) do
		res.warnings[#res.warnings + 1] = ("%s %d below the %d your gear and gems need"):format(r.attribute, r.have, r.need)
	end
	return res
end

-- Current budget with the Spirit reservation breakdown.
function M.get()
	local b = session.build()
	local ctx = M._context(b)
	local output = b.calcsTab.mainOutput
	local summary = M._summarize(output, ctx)
	summary.effectiveDps = M._effectiveDps(output, summary)
	summary.ancestralBond = ctx.ancestralBond or nil
	-- Totems stay out whatever the main skill is: when it isn't the totem skill, count them via the totem group.
	local spiritTotems, totemCost = summary.totems, summary.totemCost
	if not spiritTotems and ctx.cost and ctx.cost > 0 then
		local groups = { }
		for gi in pairs(ctx.totemGroups) do groups[#groups + 1] = gi end
		table.sort(groups)
		if groups[1] then
			local calcFunc = M._calculator(b)
			local s = M._summarize(calcFunc({ mainSocketGroup = groups[1] }), ctx, groups[1])
			spiritTotems, totemCost = s.totems, s.totemCost
		end
	end
	summary.reservations = util.array()
	for _, s in ipairs(ctx.skills) do
		if s.totem and spiritTotems then
			summary.reservations[#summary.reservations + 1] = { name = s.name .. " totems", spirit = (totemCost or 0) * spiritTotems, totem = true, count = spiritTotems }
		else
			summary.reservations[#summary.reservations + 1] = { name = s.name, spirit = s.spirit }
		end
	end
	if spiritTotems then
		-- Spirit actually in use once every affordable totem is out.
		summary.free = summary.spirit - (summary.reserved - (totemCost or 0) * ctx.pobCount) - (totemCost or 0) * spiritTotems
	else
		summary.free = summary.unreserved
	end
	local main = b.calcsTab.mainEnv and b.calcsTab.mainEnv.player and b.calcsTab.mainEnv.player.mainSkill
	local ge = main and main.activeEffect and main.activeEffect.grantedEffect
	summary.skill = ge and ge.name or nil
	summary.ehp = output.TotalEHP or 0
	summary.life = output.Life or 0
	summary.es = output.EnergyShield or 0
	summary.resources = M._resources(output)
	summary.defence = {
		armour = output.Armour or 0,
		evasion = output.Evasion or 0,
		block = output.EffectiveBlockChance or output.BlockChance or 0,
		lifeRegen = output.LifeRegenRecovery or 0,
		fire = output.FireResist or 0,
		cold = output.ColdResist or 0,
		lightning = output.LightningResist or 0,
		chaos = output.ChaosResist or 0,
		maxHit = output.PhysicalMaximumHitTaken or 0,
	}
	return summary
end

-- Resources the character has or the main skill spends, besides Spirit (reported separately).
function M._resources(output)
	local res = util.array()
	local function add(key, label, total, extra)
		local cost = output[key .. "PerSecondCost"]
		if (total or 0) > 0 or (cost or 0) > 0 then
			local r = extra or { }
			r.key, r.label, r.total = key, label, total or 0
			r.costPerSecond = (cost or 0) > 0 and cost or nil
			res[#res + 1] = r
		end
	end
	add("Mana", "Mana", output.Mana, { unreserved = output.ManaUnreserved, regen = output.ManaRegenRecovery })
	add("Rage", "Rage", output.MaximumRage)
	add("Ward", "Runic Ward", output.Ward, { regen = output.WardRegenRecovery })
	-- Life and ES appear here only when the main skill spends them (they are shown with EHP anyway).
	for _, key in ipairs({ "Life", "ES" }) do
		local cost = output[key .. "PerSecondCost"]
		if (cost or 0) > 0 then
			res[#res + 1] = { key = key, label = key == "ES" and "Energy Shield" or "Life", total = key == "ES" and output.EnergyShield or output.Life, costPerSecond = cost }
		end
	end
	return res
end

-- Allocated jewel sockets this jewel can go into, as slot names. `wanted` is a slot name ("Jewel 12345"), a bare
-- passive node id, or nil for every socket the build has allocated.
local function jewelSlotsFor(b, item, wanted)
	if wanted ~= nil then
		local name = tostring(wanted)
		if name:match("^%d+$") then
			name = "Jewel " .. name
		end
		local slot = b.itemsTab.slots[name]
		if not slot or not slot.nodeId then
			util.fail("Not a jewel socket: " .. tostring(wanted) .. " (use a slot like \"Jewel 12345\" from list_items)")
		end
		if not b.spec.allocNodes[slot.nodeId] then
			util.fail(("Jewel socket %s is not allocated on your passive tree"):format(name))
		end
		if not b.itemsTab:IsItemValidForSlot(item, name) then
			util.fail(("%s can't go into %s"):format(item.name, name))
		end
		return { name }
	end
	local res = { }
	for _, slot in ipairs(b.itemsTab.orderedSlots) do
		if slot.nodeId and b.spec.allocNodes[slot.nodeId] and b.itemsTab:IsItemValidForSlot(item, slot.slotName) then
			res[#res + 1] = slot.slotName
		end
	end
	if #res == 0 then
		util.fail("No allocated jewel socket on your passive tree can hold this jewel")
	end
	return res
end

local function slotFor(b, item, wanted)
	-- A jewel's "primary slot" is just "Jewel", which is not a slot: it goes into one of the allocated sockets.
	if item.type == "Jewel" then
		return jewelSlotsFor(b, item, wanted)
	end
	if wanted then
		if not b.itemsTab.slots[wanted] then
			util.fail("Unknown slot: " .. tostring(wanted))
		end
		return { wanted }
	end
	local primary = item:GetPrimarySlot()
	-- Upstream only maps shields and quivers to the off-hand; a Focus comes back as "Focus", which is not a slot.
	if item.type == "Focus" then
		primary = "Weapon 2"
	end
	if not b.itemsTab.slots[primary] then
		util.fail(("No slot for %s items (%s)"):format(tostring(item.type), tostring(primary)))
	end
	if primary == "Ring 1" then
		return M._ringSlots(b)
	end
	return { primary }
end

M._slotFor = slotFor

-- Ring slots the character has: two, or three with "+1 Ring Slot".
function M._ringSlots(b)
	local res = { "Ring 1", "Ring 2" }
	local env = b.calcsTab.mainEnv
	if b.itemsTab.slots["Ring 3"] and env and env.modDB and env.modDB:Flag(nil, "AdditionalRingSlot") then
		res[3] = "Ring 3"
	end
	return res
end

-- The slot an item goes into when none is named: for rings the one check_item recommends, not always Ring 1.
function M._defaultSlot(item, text)
	if item.type == "Ring" then
		return M.check_item({ text = text }).slot
	end
	return item:GetPrimarySlot()
end

local VERDICT_RANK = { upgrade = 1, sidegrade = 2, downgrade = 3 }

-- Which ring to replace, or none, in one sentence. `ranked` holds one result per ring slot, best first.
local function ringAdvice(ranked)
	local function label(r)
		return r.replaces and ("%s (%s)"):format(r.slot, r.replaces) or (r.slot .. " (empty)")
	end
	local best = ranked[1]
	local numbers = ("%+.1f%% DPS, %+.1f%% effective HP"):format(best.dpsPercent, best.ehpPercent)
	if #best.warnings > 0 then
		numbers = numbers .. " (read the warnings first)"
	end
	if best.verdict == "downgrade" or (best.replaces and best.dpsPercent + best.ehpPercent < 0.05) then
		return ("Keep the rings you have. The better slot for this one would be %s: %s."):format(label(best), numbers)
	elseif not best.replaces then
		return ("Put it in %s, which is empty: %s."):format(best.slot, numbers)
	elseif best.verdict == "sidegrade" then
		return ("No clear gain in any ring slot. The better one would be %s: %s."):format(label(best), numbers)
	end
	local keep, also = { }, false
	for i = 2, #ranked do
		keep[#keep + 1] = label(ranked[i])
		also = also or ranked[i].verdict == "upgrade"
	end
	return ("Replace %s: %s. Keep %s%s."):format(label(best), numbers, table.concat(keep, " and "),
		also and ", where it would gain less" or "")
end

-- The full check of `item` in one slot. `calc` holds what every slot of the same check shares.
local function checkSlot(b, item, slotName, calc)
	local ctx, calcFunc, baseOutput = calc.ctx, calc.calcFunc, calc.baseOutput
	local out = calcFunc({ repSlotName = slotName, repItem = item })
	local cmp = M._compare(baseOutput, out, ctx)
	-- nil for an empty socket or slot (selItemId is 0 then).
	local current = b.itemsTab.items[b.itemsTab.slots[slotName].selItemId]

	-- Each damage skill, measured as the main skill, with its totems counted.
	local skills = util.array()
	for gi, group in ipairs(b.skillsTab.socketGroupList) do
		if group.enabled ~= false and group.displaySkillList and group.displaySkillList[1] then
			local now = calc.before[gi]
			if not now then
				local before = calcFunc({ mainSocketGroup = gi })
				now = { summary = M._summarize(before, ctx, gi) }
				now.dps = M._effectiveDps(before, now.summary)
				calc.before[gi] = now
			end
			local after = calcFunc({ mainSocketGroup = gi, repSlotName = slotName, repItem = item })
			local sb, sa = now.summary, M._summarize(after, ctx, gi)
			local eb, ea = now.dps, M._effectiveDps(after, sa)
			local lost = group.sourceItem and group.slot == slotName and not M._itemGrants(item, group)
			if lost then
				ea = 0
			end
			if eb >= 0.01 or ea >= 0.01 then
				local ge = group.displaySkillList[#group.displaySkillList].activeEffect.grantedEffect
				skills[#skills + 1] = {
					group = gi,
					name = ge and ge.name or ("Group " .. gi),
					isMain = b.mainSocketGroup == gi or nil,
					before = eb,
					after = ea,
					percent = eb >= 0.01 and (ea / eb - 1) * 100 or nil,
					totemsBefore = sb.totems,
					totemsAfter = (not lost) and sa.totems or nil,
					lost = lost or nil,
				}
			end
		end
	end

	local function stat(key)
		return { before = baseOutput[key] or 0, after = out[key] or 0 }
	end
	local defence = {
		Life = stat("Life"), EnergyShield = stat("EnergyShield"), Mana = stat("Mana"), TotalEHP = stat("TotalEHP"),
		FireResist = stat("FireResist"), ColdResist = stat("ColdResist"), LightningResist = stat("LightningResist"),
		ChaosResist = stat("ChaosResist"), PhysicalMaximumHitTaken = stat("PhysicalMaximumHitTaken"),
		LifeRegenRecovery = stat("LifeRegenRecovery"),
	}

	local lostSkills = util.array()
	for _, group in ipairs(b.skillsTab.socketGroupList) do
		if group.sourceItem and group.slot == slotName and group.enabled ~= false and group.displaySkillList and group.displaySkillList[1] and not M._itemGrants(item, group) then
			local ge = group.displaySkillList[1].activeEffect.grantedEffect
			lostSkills[#lostSkills + 1] = ge and ge.name or "?"
		end
	end
	-- The game won't let the character wear it yet (the requirement includes runes and other augments).
	local needLevel = item.requirements and item.requirements.level or 0
	local levelShort = needLevel > (b.characterLevel or 1) and { need = needLevel, have = b.characterLevel } or nil
	if levelShort then
		table.insert(cmp.warnings, 1, ("Needs level %d: the character is level %d, so it can't be equipped yet"):format(needLevel, b.characterLevel))
	end
	if #lostSkills > 0 then
		cmp.warnings[#cmp.warnings + 1] = "Removes skills granted by " .. (current and current.name or "the current item") .. ": " .. table.concat(lostSkills, ", ")
	end

	-- Verdict, judged on the main skill (all totems) and effective HP.
	local main
	for _, s in ipairs(skills) do
		if s.isMain then main = s end
	end
	local dpsPct = main and main.percent or 0
	local ehpPct = defence.TotalEHP.before > 0 and (defence.TotalEHP.after / defence.TotalEHP.before - 1) * 100 or 0
	local reasons = util.array()
	local verdict
	if #cmp.warnings > 0 then
		for _, w in ipairs(cmp.warnings) do reasons[#reasons + 1] = w end
	end
	if main then
		reasons[#reasons + 1] = ("%s: %s DPS%s"):format(main.name, ("%+.1f%%"):format(dpsPct),
			main.totemsAfter and (" (" .. main.totemsAfter .. " totem" .. (main.totemsAfter == 1 and "" or "s") .. ")") or "")
	end
	reasons[#reasons + 1] = ("Effective HP %+.1f%%"):format(ehpPct)
	local lostTotems = main and main.totemsBefore and main.totemsAfter and main.totemsAfter < main.totemsBefore
	-- Lost totems or a new Spirit shortfall always lose. Otherwise weigh damage against defence: a big gain on one
	-- side outweighs a small loss on the other, but a loss of more than 15% on either side is never an upgrade.
	local net = dpsPct + ehpPct
	if lostTotems or (cmp.after.spiritShort and not cmp.before.spiritShort) or net <= -2 then
		verdict = "downgrade"
	elseif net >= 2 and dpsPct > -15 and ehpPct > -15 then
		verdict = "upgrade"
	else
		verdict = "sidegrade"
	end
	return {
		item = item.name,
		slot = slotName,
		replaces = current and current.name or nil,
		verdict = verdict,
		dpsPercent = dpsPct,
		ehpPercent = ehpPct,
		reasons = reasons,
		warnings = cmp.warnings,
		unsupported = calc.unsupported,
		budget = { before = cmp.before, after = cmp.after },
		lostSkills = lostSkills,
		levelShort = levelShort,
		skills = skills,
		defence = defence,
		caveat = "PoB's calculation for your current Config settings. Skills the new item grants are not counted until it is equipped; skills the replaced item granted are removed.",
	}
end

-- "Check before you buy": every damage skill (counting totems), Spirit/totems, defences, requirements, verdict.
-- A ring is checked in every ring slot: `slots` has the full result for each, `recommended` is the slot it does best
-- in and `advice` says which ring to replace, if any. The top level describes `slot` when given, else the best one.
function M.check_item(params)
	local b = session.build()
	local item = new("Item"):Item(util.require(params, "text", "string"))
	if not item.base then
		util.fail("Could not parse item (unknown base type)")
	end
	item:NormaliseQuality()
	item:BuildModList()
	local calc = { ctx = M._context(b), before = { }, unsupported = util.array() }
	calc.calcFunc, calc.baseOutput = M._calculator(b)

	-- Mod lines PoB can't parse (flavour text, unsupported mods): reported, never fatal, and not counted in the numbers.
	for _, line in ipairs(require("pobapi.api.items").describe(item, true).mods) do
		if not line.supported then
			calc.unsupported[#calc.unsupported + 1] = line.text
		end
	end

	local names = slotFor(b, item, params.slot)
	if item.type == "Ring" and names[1]:match("^Ring %d$") then
		local results, ranked, picked = util.array(), { }, nil
		for i, slotName in ipairs(M._ringSlots(b)) do
			local r = checkSlot(b, item, slotName, calc)
			results[i], ranked[i] = r, r
			if slotName == params.slot then picked = r end
		end
		table.sort(ranked, function(x, y)
			if x.verdict ~= y.verdict then
				return VERDICT_RANK[x.verdict] < VERDICT_RANK[y.verdict]
			end
			local nx, ny = x.dpsPercent + x.ehpPercent, y.dpsPercent + y.ehpPercent
			if nx ~= ny then
				return nx > ny
			elseif (x.replaces == nil) ~= (y.replaces == nil) then
				return x.replaces == nil -- an empty slot costs nothing
			end
			return x.slot < y.slot
		end)
		local res = { }
		for k, v in pairs(picked or ranked[1]) do res[k] = v end
		res.slots, res.recommended, res.advice = results, ranked[1].slot, ringAdvice(ranked)
		return res
	end

	-- Pick the slot where it does best (e.g. the weakest jewel).
	local best, bestScore
	for _, slotName in ipairs(names) do
		local score = 0
		if #names > 1 then
			local out = calc.calcFunc({ repSlotName = slotName, repItem = item })
			local cmp = M._compare(calc.baseOutput, out, calc.ctx)
			score = cmp.effectiveBefore > 0 and (cmp.effectiveAfter / cmp.effectiveBefore - 1) or 0
			local ehp = calc.baseOutput.TotalEHP or 0
			score = score + (ehp > 0 and ((out.TotalEHP or 0) / ehp - 1) or 0)
		end
		if not best or score > bestScore then
			best, bestScore = slotName, score
		end
	end
	if not best then
		util.fail("This item doesn't fit any of your slots")
	end
	return checkSlot(b, item, best, calc)
end

-- Why does the item change a skill's damage? Which mod lines of the current item carry it, which lines of the new item
-- bring it back, and which stats moved. Lines are measured one at a time (removing just that line), so shares overlap:
-- damage multiplies, the shares do not add up to the total.
local LINE_LISTS = { "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines" }
local EXPLAIN_STATS = {
	{ key = "Speed", label = "Casts / attacks per second" },
	{ key = "HitChance", label = "Hit chance", pct = true },
	{ key = "CritChance", label = "Critical hit chance", pct = true },
	{ key = "CritMultiplier", label = "Critical hit multiplier" },
	{ key = "PhysicalHitAverage", label = "Physical damage per hit" },
	{ key = "FireHitAverage", label = "Fire damage per hit" },
	{ key = "ColdHitAverage", label = "Cold damage per hit" },
	{ key = "LightningHitAverage", label = "Lightning damage per hit" },
	{ key = "ChaosHitAverage", label = "Chaos damage per hit" },
	{ key = "AverageHit", label = "Average damage per hit" },
	{ key = "TotalDPS", label = "Damage per second (one totem)" },
}

-- A copy of `item` without one mod line, rebuilt from its parsed lines (not re-parsed from text: round-tripping
-- corrupted, runed or enchanted uniques through text changes what they do, which would blame every line).
local function withoutLine(item, key, index)
	local copy = setmetatable({ }, getmetatable(item))
	for k, v in pairs(item) do copy[k] = v end
	if key then
		local lines = { }
		for i, line in ipairs(item[key]) do
			if i ~= index then lines[#lines + 1] = line end
		end
		copy[key] = lines
	end
	copy:BuildModList()
	return copy
end

-- Returns the lines' worth and the control: the same rebuild with nothing removed, which must match the real item.
local function lineWorth(b, calcFunc, ctx, group, slotName, item, fullDps)
	local function dpsWith(copy)
		local out = calcFunc({ mainSocketGroup = group, repSlotName = slotName, repItem = copy })
		return M._effectiveDps(out, M._summarize(out, ctx, group))
	end
	local control = dpsWith(withoutLine(item))
	local rows = util.array()
	for _, key in ipairs(LINE_LISTS) do
		for i, line in ipairs(item[key] or { }) do
			if line.line and line.line ~= "" then
				local without = dpsWith(withoutLine(item, key, i))
				rows[#rows + 1] = {
					text = util.strip(line.line),
					kind = key:gsub("ModLines$", ""),
					-- Share of the skill's damage this line provides: what removing it would cost.
					percent = control > 0 and (control - without) / control * 100 or 0,
					without = without,
				}
			end
		end
	end
	table.sort(rows, function(a, c) return math.abs(a.percent) > math.abs(c.percent) end)
	-- A rebuild that doesn't reproduce the real item (more than 1% off) makes the shares approximate.
	return rows, fullDps > 0 and math.abs(control - fullDps) / fullDps > 0.01 or false
end

local function keepSignificant(rows, limit)
	local kept = util.array()
	for _, r in ipairs(rows) do
		if #kept >= limit then break end
		if math.abs(r.percent) >= 0.5 then kept[#kept + 1] = r end
	end
	return kept
end

function M.explain_item(params)
	local b = session.build()
	local item = new("Item"):Item(util.require(params, "text", "string"))
	if not item.base then
		util.fail("Could not parse item (unknown base type)")
	end
	item:NormaliseQuality()
	item:BuildModList()
	local group = tonumber(util.require(params, "group", "number"))
	local slotName = util.require(params, "slot", "string")
	if not b.itemsTab.slots[slotName] then
		util.fail("Unknown slot: " .. slotName)
	end
	local sg = b.skillsTab.socketGroupList[group]
	if not sg then
		util.fail("No socket group " .. tostring(group))
	end
	local ctx = M._context(b)
	local calcFunc = M._calculator(b)
	local before = calcFunc({ mainSocketGroup = group })
	local after = calcFunc({ mainSocketGroup = group, repSlotName = slotName, repItem = item })
	local sb, sa = M._summarize(before, ctx, group), M._summarize(after, ctx, group)
	local eb, ea = M._effectiveDps(before, sb), M._effectiveDps(after, sa)
	local current = b.itemsTab.items[b.itemsTab.slots[slotName].selItemId]

	-- The current item's lines: what you lose. The new item's lines: what you get.
	local lost, lostApprox = util.array(), false
	if current then
		local rows, approx = lineWorth(b, calcFunc, ctx, group, slotName, current, eb)
		lost, lostApprox = keepSignificant(rows, 8), approx
	end
	local gainedRows, gainedApprox = lineWorth(b, calcFunc, ctx, group, slotName, item, ea)
	local gained = keepSignificant(gainedRows, 6)

	-- The stats that make up the skill's damage, when they moved.
	local moved = util.array()
	for _, def in ipairs(EXPLAIN_STATS) do
		local v, w = before[def.key], after[def.key]
		if type(v) == "number" and type(w) == "number" and v ~= w then
			local rel = v ~= 0 and (w - v) / math.abs(v) * 100 or (w > 0 and 100 or 0)
			if math.abs(rel) >= 0.5 then
				moved[#moved + 1] = { key = def.key, label = def.label, before = v, after = w, percent = rel, pct = def.pct or nil }
			end
		end
	end

	local ge = sg.displaySkillList and sg.displaySkillList[#sg.displaySkillList]
	ge = ge and ge.activeEffect and ge.activeEffect.grantedEffect
	return {
		skill = ge and ge.name or ("Group " .. group),
		group = group,
		slot = slotName,
		replaces = current and current.name or nil,
		item = item.name,
		before = eb,
		after = ea,
		percent = eb >= 0.01 and (ea / eb - 1) * 100 or nil,
		totemsBefore = sb.totems,
		totemsAfter = sa.totems,
		lost = lost,
		gained = gained,
		approximate = (lostApprox or gainedApprox) or nil,
		moved = moved,
	}
end

return M
