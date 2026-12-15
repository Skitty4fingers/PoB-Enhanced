-- tree.*: passive tree state, search, allocation and layout for rendering.
local util = require("pobapi.util")
local session = require("pobapi.session")
local treelink = require("pobapi.treelink")
local unread = require("pobapi.unread")

local M = { }

-- 1.0 "choice" passives (Bannerlord, Infernal Covenant...): one node, several effects, exactly one picked.
local function choiceOptions(node)
	local spec = session.build().spec
	local treeNode = spec.tree.nodes[node.id]
	if not (treeNode and treeNode.isMultipleChoiceVariant) then
		return nil
	end
	local picked = node.alloc and spec.hashOverrides[node.id] -- PoB keeps the pick here, not on the node
	local res = util.array()
	for i, option in ipairs(treeNode.options) do
		local stats = util.array()
		for _, line in ipairs(option.sd or option.stats or { }) do
			stats[#stats + 1] = util.strip(line)
		end
		res[i] = { id = option.effectId, name = option.name, stats = stats,
			selected = picked and picked.variantEffectId == option.effectId or nil }
	end
	return res
end

-- Passives that only exist once another node is allocated with a given choice ("Lessons in War": Redblade...).
local function requirement(node)
	local req = node.variantRequirement
	if not req then
		return nil
	end
	local tree = session.build().spec.tree
	local parent = tree.nodes[req.nodeId]
	local res = { node = req.nodeId, name = parent and parent.name, effect = req.effectId }
	for _, option in ipairs(parent and parent.options or { }) do
		if option.effectId == req.effectId then
			res.choice = option.name
		end
	end
	return res
end

local function nodeInfo(node, withStats)
	local res = {
		id = node.id,
		name = node.dn,
		type = node.type,
		ascendancy = node.ascendancyName,
		allocated = node.alloc or false,
		isAttribute = node.isAttribute or nil,
		weaponSet = (node.allocMode or 0) > 0 and node.allocMode or nil,
		choices = choiceOptions(node),
		requires = requirement(node),
	}
	if withStats then
		res.stats = unread.own(node)
		res.unread = unread.lines(node)
		if not node.alloc then
			res.pathLength = node.path and #node.path or nil
		end
	end
	return res
end

function M.get()
	local b = session.build()
	local spec = b.spec
	local used, ascUsed = spec:CountAllocNodes()
	local nodes = util.array()
	for _, node in pairs(spec.allocNodes) do
		nodes[#nodes + 1] = nodeInfo(node, true)
	end
	table.sort(nodes, function(a, c) return a.id < c.id end)
	return {
		treeVersion = spec.treeVersion,
		className = spec.curClassName,
		ascendClassName = spec.curAscendClassName,
		pointsUsed = used,
		ascendancyPointsUsed = ascUsed,
		nodes = nodes,
	}
end

-- Search nodes by name or stat text. Ignores small attribute nodes unless includeMinor.
function M.search(params)
	local query = util.require(params, "query", "string")
	local limit = params.limit or 25
	local spec = session.build().spec
	local res = util.array()
	for _, node in pairs(spec.nodes) do
		if node.dn and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" and node.type ~= "OnlyImage"
			and (params.includeMinor or node.type ~= "Normal" or node.ascendancyName) then
			local match = util.contains(node.dn, query)
			if not match then
				for _, line in ipairs(node.sd or { }) do
					if util.contains(line, query) then
						match = true
						break
					end
				end
			end
			if match and (not node.ascendancyName or node.ascendancyName == spec.curAscendClassName or params.anyAscendancy) then
				res[#res + 1] = nodeInfo(node, true)
			end
		end
	end
	table.sort(res, function(a, c)
		if a.allocated ~= c.allocated then return not a.allocated end
		return (a.pathLength or 999) < (c.pathLength or 999)
	end)
	while #res > limit do
		table.remove(res)
	end
	return res
end

function M.node(params)
	local id = util.require(params, "id", "number")
	local node = session.build().spec.nodes[id]
	if not node then
		util.fail("Unknown node id: " .. id)
	end
	return nodeInfo(node, true)
end

local function eachNode(params)
	local spec = session.build().spec
	local list = { }
	for _, id in ipairs(util.require(params, "ids", "table")) do
		local node = spec.nodes[tonumber(id)]
		if not node then
			util.fail("Unknown node id: " .. tostring(id))
		end
		list[#list + 1] = node
	end
	return spec, list
end

-- Why PoB refused to allocate a node, when there is something the caller can do about it.
local function refusal(spec, node)
	local req = requirement(node)
	if req and not req.effect then
		return ("%s is a placeholder: allocate %s and pick its choice to see the real passives"):format(node.dn, req.name or req.node)
	elseif req and not spec:IsNodeVariantVisible(node) then
		return ('%s needs %s allocated with the choice "%s"'):format(node.dn, req.name or req.node, req.choice or req.effect)
	end
end

-- Set the +5 attribute of an attribute node.
local function pickAttribute(spec, id, attribute)
	local treeNode = id and spec.tree.nodes[id]
	if not (treeNode and treeNode.isAttribute and treeNode.options) then
		util.fail("Not an attribute node: " .. tostring(id))
	end
	local index
	for i, option in ipairs(treeNode.options) do
		if (option.dn or option.name) == attribute then
			index = i
		end
	end
	if not index then
		util.fail("Unknown attribute: " .. tostring(attribute))
	end
	-- Some options (0.5's Oracle extras) only exist while the node that unlocks them is allocated.
	if not spec:IsUnlockedAttributeForNodeId(id, attribute) then
		util.fail(tostring(attribute) .. " is not unlocked on this attribute node")
	end
	spec:SwitchAttributeNode(id, index)
	spec:ReplaceNode(spec.nodes[id], spec.hashOverrides[id])
end

-- The attribute nodes that allocating `ids` would take, and what can be picked on them. PoB makes them all Strength
-- unless told otherwise, so the UI asks first. For one allocated attribute node: that node and its `current` pick.
function M.attribute_path(params)
	local spec, list = eachNode(params)
	local nodes, taken, current = util.array(), { }, nil
	local function take(node)
		if not taken[node] then
			taken[node] = true
			if node.isAttribute and not node.alloc then
				nodes[#nodes + 1] = node.id
			end
		end
	end
	for _, node in ipairs(list) do
		local adjacent = false
		for _, other in ipairs(node.linked or { }) do
			adjacent = adjacent or taken[other]
		end
		for _, pathNode in ipairs(not node.alloc and not adjacent and node.path or { }) do
			take(pathNode)
		end
		if node.path and not node.alloc then
			take(node)
		end
	end
	if #list == 1 and list[1].alloc and list[1].isAttribute then
		nodes[1], current = list[1].id, list[1].dn
	end
	local options = util.array()
	if nodes[1] then
		local output = session.build().calcsTab.mainOutput
		for _, name in ipairs(spec:GetUnlockedAttributeListForNodeId(nodes[1])) do
			local short = name:sub(1, 3)
			options[#options + 1] = { name = name, value = output[short], required = output["Req" .. short] }
		end
	end
	return { nodes = nodes, options = options, current = current }
end

-- params.attribute: what every attribute node on the way becomes (PoB's default is Strength).
-- params.weaponSet: 1, 2 (or 3 with "Gain an additional Weapon Set") spends weapon set points; default normal points.
function M.allocate(params)
	local spec, list = eachNode(params)
	local weaponSet = tonumber(params.weaponSet) or 0
	if weaponSet > session.build().itemsTab:GetWeaponSetCount() then
		util.fail("This build has no weapon set " .. weaponSet)
	end
	local had = { }
	for id in pairs(spec.allocNodes) do
		had[id] = true
	end
	local failed = util.array()
	local prevMode = spec.allocMode
	spec.allocMode = weaponSet
	local reasons
	for _, node in ipairs(list) do
		if not node.alloc then
			if node.path then
				spec:AllocNode(node)
			end
			if not node.alloc then
				failed[#failed + 1] = node.id
				local reason = refusal(spec, node)
				if reason then
					reasons = reasons or { }
					reasons[tostring(node.id)] = reason
				end
			end
		end
	end
	spec.allocMode = prevMode
	if params.attribute then
		local added = { }
		for id, node in pairs(spec.allocNodes) do
			if not had[id] and node.isAttribute then
				added[#added + 1] = id
			end
		end
		for _, id in ipairs(added) do
			pickAttribute(spec, id, params.attribute)
		end
	end
	session.recalc()
	local res = M.get()
	res.failed = failed
	res.failedReasons = reasons
	return res
end

-- Pick the effect of a choice passive: choice = effect id (from `choices`) or its name. Passives that depend on the
-- previous choice are deallocated, as in game.
function M.set_choice(params)
	local spec = session.build().spec
	local id = util.require(params, "id", "number")
	local wanted = util.require(params, "choice")
	local node = spec.nodes[id]
	local options = node and choiceOptions(node)
	if not options then
		util.fail("Not a choice passive: " .. tostring(id))
	end
	if not node.alloc then
		util.fail(("Allocate %s first, then pick its effect"):format(spec.tree.nodes[id].name))
	end
	local matches = { }
	for _, option in ipairs(options) do
		if option.id == tonumber(wanted) or option.name:lower() == tostring(wanted):lower() then
			matches[#matches + 1] = option
		end
	end
	if #matches ~= 1 then
		local names = { }
		for i, option in ipairs(options) do
			names[i] = ("%s (%d)"):format(option.name, option.id)
		end
		util.fail(("%s choice %q. Options: %s"):format(#matches == 0 and "Unknown" or "Ambiguous", tostring(wanted), table.concat(names, ", ")))
	end
	spec:SwitchVariantNode(id, matches[1].id)
	spec:BuildAllDependsAndPaths()
	session.recalc()
	return M.get()
end

function M.deallocate(params)
	local spec, list = eachNode(params)
	for _, node in ipairs(list) do
		if node.alloc then
			spec:DeallocNode(node)
		end
	end
	session.recalc()
	return M.get()
end

function M.reset()
	local spec = session.build().spec
	spec:ResetNodes()
	spec:BuildAllDependsAndPaths()
	session.recalc()
	return M.get()
end

-- Move the active tree to `version` (default: the newest). PoB keeps the passives whose id still exists and that still
-- connect to the start; the result says which were lost, which changed their stats and which jewels came out.
function M.convert(params)
	local b = session.build()
	local old = b.spec
	local version = params.version or latestTreeVersion
	if not treeVersions[version] then
		util.fail("Unknown tree version: " .. tostring(version))
	end
	if old.treeVersion == version then
		util.fail("This build already uses tree version " .. version)
	end
	local before, jewels = { }, { }
	for id, node in pairs(old.allocNodes) do
		if node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
			-- Compare with the plain node of each tree, so an attribute or effect pick doesn't count as a change.
			local treeNode = old.tree.nodes[id] or node
			before[id] = { id = id, name = node.dn, type = node.type, ascendancy = node.ascendancyName,
				attribute = treeNode.isAttribute and node.dn or nil, stats = table.concat(treeNode.sd or { }, "\n") }
		end
	end
	for _, slot in pairs(b.itemsTab.slots) do
		if slot.nodeId and slot.selItemId and slot.selItemId ~= 0 then
			jewels[slot.selItemId] = true
		end
	end
	local from, oldClass, oldAscendancy = old.treeVersion, old.curClassName, old.curAscendClassName
	b.treeTab:ConvertToVersion(version, true, false, true)
	local spec = b.spec
	-- PoB carries attribute picks over as whole nodes of the old tree: pick them again on the new one, and drop a pick
	-- whose id is no longer an attribute node.
	for id, override in pairs(copyTable(spec.hashOverrides, true)) do
		local treeNode = spec.tree.nodes[id]
		if not override.variantEffectId then
			spec.hashOverrides[id] = nil
			if treeNode and spec.nodes[id] then
				spec:ReplaceNode(spec.nodes[id], treeNode)
				for index, option in ipairs(treeNode.isAttribute and treeNode.options or { }) do
					if (option.dn or option.name) == override.dn and spec:IsUnlockedAttributeForNodeId(id, override.dn) then
						spec:SwitchAttributeNode(id, index)
						spec:ReplaceNode(spec.nodes[id], spec.hashOverrides[id])
						break
					end
				end
			end
		end
	end
	spec:BuildAllDependsAndPaths()
	session.recalc()

	local res = M.get()
	local removed, unlinked, changed, kept = util.array(), util.array(), util.array(), 0
	for id, was in pairs(before) do
		local treeNode = spec.tree.nodes[id]
		local row = { id = id, name = was.name, type = was.type, ascendancy = was.ascendancy }
		if not treeNode then
			removed[#removed + 1] = row
		elseif not spec.allocNodes[id] then
			row.newName = treeNode.dn ~= was.name and not was.attribute and treeNode.dn or nil
			unlinked[#unlinked + 1] = row
		else
			kept = kept + 1
			local stats = table.concat(treeNode.sd or { }, "\n")
			if stats ~= was.stats and not (was.attribute and treeNode.isAttribute) then
				row.newName = treeNode.dn ~= was.name and treeNode.dn or nil
				row.before, row.after = util.strip(was.stats), util.strip(stats)
				changed[#changed + 1] = row
			end
		end
	end
	local byName = function(a, c)
		if a.name ~= c.name then return (a.name or "") < (c.name or "") end
		return a.id < c.id
	end
	table.sort(removed, byName)
	table.sort(unlinked, byName)
	table.sort(changed, byName)
	for _, slot in pairs(b.itemsTab.slots) do
		if slot.nodeId and slot.selItemId and spec.allocNodes[slot.nodeId] then
			jewels[slot.selItemId] = nil
		end
	end
	local loose = util.array()
	for id in pairs(jewels) do
		loose[#loose + 1] = b.itemsTab.items[id] and util.strip(b.itemsTab.items[id].name) or tostring(id)
	end
	table.sort(loose)
	res.conversion = {
		from = from,
		to = spec.treeVersion,
		kept = kept,
		removed = removed,
		unlinked = unlinked,
		changed = changed,
		jewels = loose,
		classChanged = (spec.curClassName ~= oldClass or spec.curAscendClassName ~= oldAscendancy)
			and ("%s (%s) -> %s (%s)"):format(oldClass, oldAscendancy, spec.curClassName, spec.curAscendClassName) or nil,
	}
	return res
end

-- Choose the +5 attribute on attribute nodes: changes = { { id = <node id>, attribute = "Strength"|"Dexterity"|"Intelligence" } }.
function M.set_attributes(params)
	local spec = session.build().spec
	for _, change in ipairs(util.require(params, "changes", "table")) do
		pickAttribute(spec, tonumber(change.id), change.attribute)
	end
	session.recalc()
	return M.get()
end

function M.export_url()
	local code = treelink.encode(session.build().spec)
	return { url = treelink.PREFIX .. code, code = code }
end

function M.import_url(params)
	local url = util.require(params, "url", "string")
	local err = treelink.decode(session.build().spec, url)
	if err then
		util.fail("Invalid tree URL: " .. tostring(err))
	end
	session.recalc()
	return M.get()
end

local function round(v)
	return math.floor(v * 10 + 0.5) / 10
end

local function width(size)
	return size and size.width or nil
end

-- Orbit of the connection between two nodes, oriented from a to b.
local function connectionOrbit(tree, a, b)
	for _, c in ipairs(tree.nodes[a.id] and tree.nodes[a.id].connections or { }) do
		if c.id == b.id then
			return c.orbit or 0
		end
	end
	for _, c in ipairs(tree.nodes[b.id] and tree.nodes[b.id].connections or { }) do
		if c.id == a.id then
			return -(c.orbit or 0)
		end
	end
	return 0
end

-- Circle (cx, cy, r) a connection follows, mirroring PassiveTree:BuildConnector. nil for straight lines.
local function connectionArc(tree, n1, n2, orbit)
	local s = tree.scaleImage
	if orbit ~= 0 and tree.orbitRadii[math.abs(orbit) + 1] then
		local r = tree.orbitRadii[math.abs(orbit) + 1] * s
		local dx, dy = n2.x - n1.x, n2.y - n1.y
		local dist = math.sqrt(dx * dx + dy * dy)
		if dist > 0 and dist < r * 2 then
			local perp = math.sqrt(r * r - dist * dist / 4) * (orbit > 0 and 1 or -1)
			return n1.x + dx / 2 + perp * (dy / dist), n1.y + dy / 2 - perp * (dx / dist), r
		end
	elseif n1.group and n1.group == n2.group and n1.o and n1.o > 0 and n1.o == n2.o then
		return n1.group.x * s, n1.group.y * s, tree.orbitRadii[n1.o + 1] * s
	end
end

-- Geometry and artwork for rendering the tree. Asset names resolve through /tree-art/<version>/manifest.json.
function M.layout()
	local spec = session.build().spec
	local tree = spec.tree
	local s = tree.scaleImage
	local nodes = util.array()
	local edges = util.array()
	local decorations = util.array()
	for id, node in pairs(spec.nodes) do
		-- Base tree node: spec.nodes may hold a per-build attribute override.
		local treeNode = tree.nodes[id] or node
		if node.x and node.group and node.type == "OnlyImage" then
			if node.activeEffectImage then
				decorations[#decorations + 1] = { x = round(node.x), y = round(node.y), image = node.activeEffectImage, r = width(node.targetSize) }
			end
		elseif node.x and node.group then
			local size = node.targetSize or { }
			local entry = {
				id = id,
				x = round(node.x),
				y = round(node.y),
				type = node.type,
				name = treeNode.dn or node.dn,
				ascendancy = node.ascendancyName,
				alloc = node.alloc or nil,
				icon = treeNode.icon,
				r = size.width,
				fr = width(size.overlay),
				effect = treeNode.activeEffectImage,
				er = width(size.effect),
			}
			if node.type == "AscendClassStart" then
				entry.frame = { "AscendancyMiddle", "AscendancyMiddle", "AscendancyMiddle" }
			elseif node.overlay then
				entry.frame = { node.overlay.unalloc, node.overlay.path, node.overlay.alloc }
			end
			if treeNode.isAttribute and treeNode.options then
				entry.options = util.array()
				for _, option in ipairs(treeNode.options) do
					entry.options[#entry.options + 1] = { name = option.name, icon = option.icon }
				end
			elseif treeNode.isMultipleChoiceVariant then
				entry.choices = choiceOptions(treeNode)
				for i, option in ipairs(treeNode.options) do
					entry.choices[i].icon = option.icon
				end
			end
			-- Class-dependent passives (1.0): another name, icon and stats for some classes or ascendancies. The layout
			-- is cached for every build, so each version is listed and the current class picks one.
			if treeNode.isSwitchable and treeNode.options then
				entry.classOptions = { }
				for owner, option in pairs(treeNode.options) do
					entry.classOptions[owner] = { name = option.dn or option.name, icon = option.icon }
				end
			end
			entry.requires = requirement(treeNode)
			entry.unread = unread.lines(treeNode)
			nodes[#nodes + 1] = entry
			for _, other in ipairs(node.linked or { }) do
				if other.id > id and other.x and other.group and other.type ~= "OnlyImage" and (node.ascendancyName == other.ascendancyName) then
					local cx, cy, r = connectionArc(tree, node, other, connectionOrbit(tree, node, other))
					edges[#edges + 1] = cx and { id, other.id, round(cx), round(cy), round(r) } or { id, other.id }
				end
			end
		end
	end
	local classes = util.array()
	for classId, class in pairs(tree.classes) do
		local bg = class.background
		if bg then
			local ascendancyImages = { }
			for ascendClassId, ascendClass in pairs(class.classes or { }) do
				if ascendClassId ~= 0 and ascendClass.background then
					ascendancyImages[ascendClass.id or ascendClass.name] = ascendClass.background.image
				end
			end
			classes[#classes + 1] = {
				id = classId,
				name = class.name,
				startNode = class.startNodeId,
				image = bg.image,
				ascendancyImages = ascendancyImages,
				x = round(bg.x * s),
				y = round(bg.y * s),
				w = bg.width,
				h = bg.height,
				treeW = width(bg.bg),
				activeW = width(bg.active),
			}
		end
	end
	local ascendancies = util.array()
	for name, data in pairs(tree.ascendNameMap) do
		local bg = data.ascendClass.background
		if bg then
			ascendancies[#ascendancies + 1] = {
				name = name,
				className = data.class.name,
				image = bg.image,
				x = round(bg.x * s),
				y = round(bg.y * s),
				w = bg.width,
				h = bg.height,
				replace = data.ascendClass.replace,
				replaceBy = data.ascendClass.replaceBy,
			}
		end
	end
	return {
		treeVersion = spec.treeVersion,
		nodes = nodes,
		edges = edges,
		decorations = decorations,
		classes = classes,
		ascendancies = ascendancies,
	}
end

return M
