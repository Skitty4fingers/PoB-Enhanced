-- calcs.*: PoB's Calcs tab, read-only: its sections with every value, and the breakdown behind any value.
-- The values come from PoB's own Calcs environment (calcsTab.calcsEnv), which follows the main skill here.
local util = require("pobapi.util")
local session = require("pobapi.session")

local M = { }

local MODES = { UNBUFFED = true, BUFFED = true, COMBAT = true, EFFECTIVE = true }

-- Point the Calcs environment at the main skill (and a mode), recalculating only when that changes.
local function prepare(params)
	local b = session.build()
	local calcsTab = b.calcsTab
	local changed = false
	if calcsTab.input.skill_number ~= b.mainSocketGroup then
		calcsTab.input.skill_number = b.mainSocketGroup
		changed = true
	end
	local mode = params.mode and tostring(params.mode):upper()
	if mode and MODES[mode] and calcsTab.input.misc_buffMode ~= mode then
		calcsTab.input.misc_buffMode = mode
		changed = true
	end
	if changed or not calcsTab.calcsEnv then
		session.recalc()
	end
	local env = calcsTab.calcsEnv
	local actor = params.minion and env.minion or env.player
	return b, calcsTab, actor
end

local function hex(colour)
	if type(colour) ~= "string" then return nil end
	local h = colour:match("%^x(%x%x%x%x%x%x)")
	return h and ("#" .. h) or nil
end

-- A cell's address: section, sub-section, row and column (1-based), as "s.u.r.c".
local function find(calcsTab, ref)
	local s, u, r, c = tostring(ref or ""):match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
	local section = s and calcsTab.sectionList[tonumber(s)]
	local sub = section and section.subSection[tonumber(u)]
	local row = sub and sub.data[tonumber(r)]
	local cell = row and row[tonumber(c)]
	if not cell then
		util.fail("Unknown Calcs cell: " .. tostring(ref))
	end
	return cell
end

function M.sections(params)
	local b, calcsTab, actor = prepare(params or { })
	if not actor then
		util.fail("This build has no minion to show")
	end
	local check = function(obj) return calcsTab:CheckFlag(obj, actor) end
	local res = util.array()
	-- The first section is the skill picker (controls only); the main skill is chosen elsewhere.
	for s = 2, #calcsTab.sectionList do
		local section = calcsTab.sectionList[s]
		if check(section) then
			local subs = util.array()
			for u, sub in ipairs(section.subSection) do
				local rows = util.array()
				for r, row in ipairs(sub.data) do
					if type(row) == "table" and check(row) then
						local cells = util.array()
						local any = false
						for c, cell in ipairs(row) do
							if cell.format and check(cell) then
								local text = formatCalcStr(cell.format, actor, cell)
								cells[#cells + 1] = { text = text, ref = ("%d.%d.%d.%d"):format(s, u, r, c), breakdown = #cell > 0 or nil }
								any = any or util.strip(text):match("%S") ~= nil
							else
								cells[#cells + 1] = { text = "" }
							end
						end
						if any or row.label then
							rows[#rows + 1] = { label = row.label, color = hex(row.color), cells = cells }
						end
					end
				end
				if #rows > 0 then
					subs[#subs + 1] = {
						label = sub.label,
						extra = sub.data.extra and formatCalcStr(sub.data.extra, actor) or nil,
						rows = rows,
					}
				end
			end
			if #subs > 0 then
				res[#res + 1] = { id = section.id, group = section.group, color = hex(section.colour), width = section.widthCols, subsections = subs }
			end
		end
	end
	local group = b.skillsTab.socketGroupList[b.mainSocketGroup]
	return {
		skill = group and (group.displayLabel or group.label) or nil,
		mode = calcsTab.input.misc_buffMode or "EFFECTIVE",
		hasMinion = calcsTab.calcsEnv.minion ~= nil,
		sections = res,
	}
end

local function cellText(v)
	if v == nil then return nil end
	if type(v) == "number" then return util.strip(formatNumSep(tostring(round(v, 4)))) end
	return tostring(v)
end

-- The breakdown PoB shows when you hover a value: text lines and tables (formulas, damage types, modifier sources).
function M.breakdown(params)
	local _, calcsTab, actor = prepare(params)
	local cell = find(calcsTab, params.ref)
	local control = calcsTab.controls.breakdown
	control.sourceData = nil
	control.forceActor = params.minion and "minion" or nil
	control:SetBreakdownData(cell, true, control.forceActor)
	local out = util.array()
	for _, section in ipairs(control.shown and control.sectionList or { }) do
		if section.type == "TEXT" then
			local lines = util.array()
			for _, line in ipairs(section.lines) do lines[#lines + 1] = line end
			out[#out + 1] = { type = "text", lines = lines }
		elseif section.type == "TABLE" then
			local cols, rows = util.array(), util.array()
			for _, col in ipairs(section.colList) do
				local used = false
				for _, row in ipairs(section.rowList) do
					if row[col.key] ~= nil and tostring(row[col.key]) ~= "" then used = true break end
				end
				if used then cols[#cols + 1] = { key = col.key, label = col.label, right = col.right or nil } end
			end
			for _, row in ipairs(section.rowList) do
				local r = { }
				for _, col in ipairs(cols) do r[col.key] = cellText(row[col.key]) end
				rows[#rows + 1] = r
			end
			out[#out + 1] = { type = "table", label = section.label, footer = section.footer, cols = cols, rows = rows }
		end
	end
	control.sourceData = nil
	return { sections = out }
end

return M
