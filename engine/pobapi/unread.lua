-- Passive stat lines PoB can't read. PoB drops such a line whole, so every number is computed without it and a what-if
-- shows no change. Callers report the lines, so that "no change" isn't taken for "worthless".
local util = require("pobapi.util")

local M = { }

-- Lines that describe how the tree works, or introduce the stats below: nothing is missing from the numbers.
local TREE_RULES = { "^Select ", "^Choose ", "^Enables a set of passives", ":$" }

local function isTreeRule(line)
	for _, pattern in ipairs(TREE_RULES) do
		if line:match(pattern) then
			return true
		end
	end
	return false
end

-- The node's own stat lines. PoB lists every option's lines on a choice passive until one is picked; those are not
-- its stats (tree.lua reports them as `choices`), so stop at the first option name.
function M.own(node)
	local res = util.array()
	for i, line in ipairs(node.sd or { }) do
		if node.mods and node.mods[i] and node.mods[i].isVariantName then
			break
		end
		res[i] = util.strip(line)
	end
	return res
end

-- The node's unread lines, or nil when PoB reads all of them.
function M.lines(node)
	local res = util.array()
	for i, line in ipairs(M.own(node)) do
		local mod = node.mods and node.mods[i]
		if mod and (not mod.list or mod.extra) and not isTreeRule(line) then
			res[#res + 1] = line
		end
	end
	return #res > 0 and res or nil
end

-- { id, name, lines } for every node of `list` with unread lines, or nil when there are none.
function M.nodes(list)
	local res = util.array()
	for _, node in ipairs(list) do
		local lines = M.lines(node)
		if lines then
			res[#res + 1] = { id = node.id, name = node.dn, lines = lines }
		end
	end
	return #res > 0 and res or nil
end

return M
