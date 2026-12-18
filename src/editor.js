/// <reference path="../types/gamma-global.d.ts" />

// The editor: controls for the store's recipe and background, and all of it as JSON5

import { FIELDS, fieldApplies, NOISE, NOISE_3D, packValue } from "./surface.js"
import { MODIFIER_GROUPS } from "./gen.js"
import { fromHex, modifierIn, parseLook, parseRecipe, parseSettings, rounded, showLook, showPacked, showSettings, showValue, toHex, toLongHex, withModifier } from "./format.js"
import { SKY_DEFAULTS, SKY_LIMITS } from "./sky.js"
import { openImage } from "./images.js"
import { store } from "./store.js"
import { CATEGORY_NAMES, stage } from "./stage.js"
import { choice, codeBox, color, copyText, dial, fixed, h, icon, onDrag, picker, section, slider, toggle } from "./ui.js"

// What each category is called, by kind
const KINDS = {
	Worlds: { moon: "Moon", ice: "Ice world", rock: "Rocky", dune: "Desert", tox: "Toxic", hab: "Habitable", ocean: "Ocean", lava: "Lava" },
	"Gas planets": { igas: "Ice giant", lgas: "Light gas", gas: "Gas giant", hgas: "Heavy gas" },
	Stars: { lstar: "Small star", star: "Star", hstar: "Huge star", wd: "White dwarf", nstar: "Neutron star" },
	"Black holes": { lbh: "Small hole", bh: "Black hole", hbh: "Huge hole" },
}
const isHole = () => store.recipe.category in KINDS["Black holes"]

// Each field's label, and what it does
const ABOUT = {
	low: ["Dark", "The main darker shade, or a world's sea"], high: ["Light", "The main lighter shade, or a world's land"], highest: ["Highlights", "The lightest patches, or a world's desert"],
	lowest: ["Darkest", "The deepest patches' shade"],
	level: ["Balance", "Above 0 there's more light, below it more dark"], lowestAt: ["Darkest from", "How deep patches have to be to be the darkest: lower for more of them"], highestAt: ["Lightest from", "How high patches have to be to be highlights: lower for more of them"],
	noiseScale: ["Detail", "How many shapes there are across it"], stretch: ["Stretch", "Below 1, shapes are stretched along the equator into bands. Above, they're squeezed"],
	offsetX: ["Across", "Which part of the pattern shows, across"], offsetY: ["Up", "Which part of the pattern shows, up and down"],
	speed: ["Spin", "How fast it turns. Below 0, backwards"], drift: ["Drift", "How fast clouds move over the ground, and the ice's edge shifts"], tilt: ["Tilt", "How far its axis leans, in degrees"],
	desert: ["Desert", "How much more desert there is either side of the equator. Below 0, on the equator"],
	ice: ["Ice caps", "How far ice reaches from the poles"], iceColor: ["Ice color", "What color the ice is"], iceRough: ["Ice roughness", "How uneven the ice's edge is"],
	shadow: ["Shadow", "How dark the side away from the light is"], lightAngle: ["Light angle", "Where the light comes from, in turns anticlockwise from the right"],
	haze: ["Glow color", "The atmosphere's color. Black for the darkest shade instead"], atmo: ["Atmosphere", "How far the glow reaches, in radii"], corona: ["Corona", "How far the flickering edge of gas reaches, which makes it shine"],
	clouds: ["Cover", "How much of it clouds cover"], cloudColor: ["Cloud color", "What color clouds are"], cloudAlpha: ["Opacity", "How see-through clouds are"], cloudScale: ["Fineness", "How many times as fine as the surface clouds are"],
	ringFrom: ["Inner edge", "Where the ring starts, in radii from the middle"], ringWidth: ["Width", "How wide it is, in radii"], ringThick: ["Thickness", "How thick it looks from its edge"], ringAlpha: ["Opacity", "How see-through it is: 0 for no ring"],
	ringColor: ["Ring color", "What color the ring is"], ringBands: ["Band contrast", "How marked its bands and the gaps between them are"], ringCount: ["Bands", "How many bands it has when narrowest. Wider ones have more, up to 4 times as many"],
	ringHeat: ["Heat", "How hot it glows: 0 for a plain ring"], ringDoppler: ["Doppler", "How much hotter the side coming towards you looks"], ringFlow: ["Flow", "How fast it flows round, in times the spin"], ringLens: ["Light bending", "How far light from behind is bent around a black hole"],
	smoothing: ["Smoothing", "How smoothly the shades blend into each other: 0 is flat shades with clean edges, 1 no edges at all"],
	sharpLine: ["Sharp line", "Keeps the line between Dark and Light sharp while the rest is smoothed"],
}
// How hot a ring gets when something only hot ones have is changed, as a small hot one is (gen.js)
const NEW_HEAT = .43
// Fields with more bits than this have finer steps towards 0
const FINE_BITS = 8
const cube = k => .5 + .5 * (2 * k - 1) ** 3, uncube = k => .5 + .5 * cbrt(2 * k - 1)

// The colors to choose from quickly: those it has already
const swatches = () => [...new Set([store.recipe.color, ...["lowest", "low", "high", "highest", "haze", "cloudColor", "ringColor"].map(name => store.look[name]).filter(Boolean)].map(toLongHex))].slice(0, 6)

const field = name => {
	const f = FIELDS.get(name), [label, hint] = ABOUT[name]
	const row = { label, hint: `${hint} (${name})`, edited: () => store.isEdited(name), reset: () => store.resetField(name), idle: () => !fieldApplies(f, store.look) }
	// One that does nothing as hot as the ring is makes it hot, or not, so that it does
	const applies = () => fieldApplies(f, store.look), set = v => store.setFields({ [name]: v, ...applies() ? {} : { ringHeat: f.hot ? NEW_HEAT : 0 } })
	if (f.isColor) return color({ ...row, get: () => rounded(f, store.recipe.overrides[name] ?? store.look[name]), set, swatches })
	// A field of 1 bit is on or off
	if (f.bits === 1) return toggle({ ...row, get: () => !!packValue(f, store.look[name] ?? 0), set: on => set(on ? 1 : 0) })
	const fine = f.bits > FINE_BITS
	return slider({
		...row, lo: f.lo, hi: f.hi, step: 1, from: f.signed ? 0 : f.lo, curve: fine ? cube : null, uncurve: uncube,
		get: () => packValue(f, store.look[name] ?? 0), show: () => showValue(f, store.look[name]),
		// A slider's is the number packed, and what's typed is the value itself
		set: (v, typed) => set(typed ? rounded(f, v) : f.unpack(clamp(round(v), f.lo, f.hi))),
	})
}
const fields = names => names.split(" ").map(field)
const setting = (group, key, label, hint, step = .01) => {
	const limits = group ? SKY_LIMITS[group][key] : SKY_LIMITS[key], [lo, hi] = limits
	return slider({
		label, hint, lo, hi, step, get: () => group ? store.sky[group][key] : store.sky[key],
		show: v => `${+v.toFixed(2)}`, set: v => {
			v = clamp(step === 1 ? round(v) : +v.toFixed(3), lo, hi)
			store.setSky(group ? { ...store.sky, [group]: { ...store.sky[group], [key]: v } } : { ...store.sky, [key]: v })
		},
	})
}
const skyColor = (group, key, label, hint) => color({
	label, hint, get: () => fromHex(group ? store.sky[group][key] : store.sky[key]),
	set: c => store.setSky(group ? { ...store.sky, [group]: { ...store.sky[group], [key]: toHex(c) } } : { ...store.sky, [key]: toHex(c) }),
})
const skyToggle = (group, label) => toggle({ label, get: () => store.sky[group].show, set: show => store.setSky({ ...store.sky, [group]: { ...store.sky[group], show } }) })
const skySeed = group => fixed(h("button", { type: "button", class: "button", onclick: () => store.setSky({ ...store.sky, [group]: { ...store.sky[group], seed: floor(random() * 10000) } }) }, icon(ICONS.dice), "Rearrange"))

const DICE_DOTS = [[8, 8], [16, 8], [12, 12], [8, 16], [16, 16]].map(([x, y]) => `<path d="M${x} ${y}h.01"/>`).join("")
const ICONS = {
	dice: `<rect x="3.5" y="3.5" width="17" height="17" rx="4"/>${DICE_DOTS}`,
	generate: `<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16v5M16.500 18.500h5"/>`,
	colors: `<path d="M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.600-2.200-.5-1.500.4-2.800 2-2.800H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10z"/><path d="M7.500 12h.01M9.500 7.800h.01M14.500 7.800h.01"/>`,
	pattern: `<circle cx="12" cy="12" r="9"/><path d="M4 8.500c3 2 5-1.500 8 0s5 1 8-.3M3.200 14c3-1.500 5 1.500 8.500 0s6-.5 9 .3"/>`,
	ground: `<path d="M3 19l6-10 4 6 2.500-4L21 19z"/><path d="M7.300 12l1.700 1.200L10.700 12"/>`,
	clouds: `<path d="M7 18h10a4 4 0 0 0 .6-7.950A6 6 0 0 0 6.200 11.100 3.500 3.500 0 0 0 7 18z"/>`,
	light: `<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.500 1.500M16.900 16.900l1.500 1.500M18.400 5.600l-1.500 1.500M7.100 16.900l-1.500 1.500"/>`,
	ring: `<g transform="translate(12 12) rotate(-30)"><circle r="5.6"/><path d="M-5.14-2.23A10 2.6 0 1 0 5.14-2.23"/></g>`,
	space: `<path d="M5 5h.01M18 4h.01M20 14h.01M4 15h.01M9 20h.01M17 20h.01"/><path d="M12 7l1.300 3.700L17 12l-3.700 1.300L12 17l-1.300-3.700L7 12l3.700-1.300z"/>`,
}

// ---- Generate

const recipeBox = () => {
	let typing = false
	const box = codeBox({ label: "Recipe", paint: paintRecipe, write: () => store.text, read: text => {
		const recipe = parseRecipe(text)
		typing = true
		try { store.setRecipe(recipe) } finally { typing = false }
	} })
	return { el: box.el, refresh: () => box.refresh(typing) }
}

const categories = () => {
	const tiles = {}, canvases = {}, size = round(64 * min(devicePixelRatio, 2))
	const groups = Object.entries(KINDS).map(([kind, names]) => [h("h4", {}, kind), h("div", { class: "tiles" }, Object.entries(names).map(([name, label]) => {
		canvases[name] = h("canvas", { width: size, height: size, "aria-hidden": "true" })
		return tiles[name] = h("button", { type: "button", class: "tile", title: name, onclick: () => store.setRecipe({ category: name }) }, canvases[name], label)
	}))])
	let drawn = ""
	return { el: h("div", {}, groups), refresh: () => {
		const { category, color, modifiers, seed } = store.recipe, now = toHex(color) + modifiers + seed + (store.noise3D || store.image?.id + store.invert)
		for (const name of CATEGORY_NAMES) tiles[name].setAttribute("aria-pressed", name === category)
		if (now !== drawn) { drawn = now; stage.drawPictures(canvases) }
	} }
}

const modifier = (i, label, hint, options, enabled) => choice({
	label, hint, options: options.map(([value, label, title]) => ({ value, label, title: value ? `${title} (${value})` : title })), enabled,
	get: () => modifierIn(store.recipe.modifiers, i), set: v => store.setRecipe({ modifiers: withModifier(store.recipe.modifiers, i, v) }),
})
const scale = (i, less, more, words) => modifier(i, ...words.slice(0, 2), [
	[less + less, "−−", words[2]], [less, "−", words[3]], ["", "Auto", "As its category is"], [more, "+", words[4]], [more + more, "++", words[5]],
])
const CLOUDS = MODIFIER_GROUPS.length - 1
const cloudMark = () => modifierIn(store.recipe.modifiers, CLOUDS)
const setClouds = v => store.setRecipe({ modifiers: withModifier(store.recipe.modifiers, CLOUDS, v) })

const seedRow = () => {
	const box = h("input", { class: "number wide", type: "text", inputMode: "numeric", "aria-label": "Seed", oninput: () => {
		const v = +box.value
		if (box.value.trim() && Number.isInteger(v) && v >= 0 && v < 2 ** 32) store.setRecipe({ seed: v })
	}, onblur: () => { box.value = store.recipe.seed } })
	const by = n => () => store.setRecipe({ seed: (store.recipe.seed + n + 2 ** 32) % 2 ** 32 })
	const el = h("div", { class: "row seed" }, h("div", { class: "label", title: "Changes everything left to chance, and nothing else" }, "Seed"),
		h("button", { type: "button", class: "button square", "aria-label": "Previous seed", onclick: by(-1) }, "‹"), box,
		h("button", { type: "button", class: "button square", "aria-label": "Next seed", onclick: by(1) }, "›"),
		h("button", { type: "button", class: "button", onclick: store.newSeed }, icon(ICONS.dice), "New"))
	return { el, refresh: () => { if (document.activeElement !== box) box.value = store.recipe.seed } }
}

const overrideList = () => {
	const list = h("div", { class: "edits" })
	const clear = h("button", { type: "button", class: "button", onclick: () => store.setRecipe({ overrides: {} }) }, "Clear all")
	let drawn = null
	return { el: h("div", {}, list, clear), refresh: () => {
		const names = store.edited, key = names.map(name => name + showValue(FIELDS.get(name), store.look[name])).join()
		if (key === drawn) return
		drawn = key
		clear.hidden = !names.length
		list.replaceChildren(...names.length ? names.map(name => h("button", { type: "button", class: "edit", title: `Remove ${name}`, onclick: () => store.resetField(name) },
			`${name}: ${showValue(FIELDS.get(name), store.look[name]).replaceAll("\"", "")}`, h("span", {}, "×"))) : [h("p", { class: "hint" }, "None yet. Whatever you change below shows up here, and stays as you change the recipe.")])
	} }
}

// ---- Visual editors

// A bar of the shades by how high the pattern is, whose edges can be dragged
const SPAN = 1.1
const shadeBar = () => {
	const handles = ["lowestAt", "level", "highestAt"].map(name => h("div", { class: "handle", title: ABOUT[name][0] }))
	const bar = h("div", { class: "shade-bar" }, handles)
	const value = name => rounded(FIELDS.get(name), store.look[name])
	const edges = () => { const level = value("level"); return [-value("lowestAt") - level, -level, value("highestAt") - level] }
	let held = 0
	onDrag(bar, (x, _, e, first) => {
		const v = clamp(x, 0, 1) * 2 * SPAN - SPAN
		if (first) {
			const from = edges().map(edge => abs(edge - v))
			held = from.indexOf(min(...from))
		}
		const level = value("level"), name = ["lowestAt", "level", "highestAt"][held]
		store.setFields({ [name]: rounded(FIELDS.get(name), held === 1 ? -v : max(held ? v + level : -v - level, 0)) })
	})
	return { el: h("div", { class: "visual" }, bar, h("p", { class: "hint" }, "Drag the edges to choose how much of each shade there is.")), refresh: () => {
		const { lowest, low, high, highest } = store.surface.look, shown = (name, v) => toLongHex(rounded(FIELDS.get(name), v))
		const at = edges().map(v => clamp((v + SPAN) / (2 * SPAN), 0, 1) * 100), [a, b, c] = at
		bar.style.background = `linear-gradient(90deg, ${shown("lowest", lowest)} ${a}%, ${shown("low", low)} ${a}% ${b}%, ${shown("high", high)} ${b}% ${c}%, ${shown("highest", highest)} ${c}%)`
		handles.forEach((el, i) => { el.style.left = `${at[i]}%` })
	} }
}

// An image of the player's own in place of the flat noise
const imageRow = () => {
	const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
		const [chosen] = file.files
		// So the same one can be chosen again
		file.value = ""
		if (!chosen) return
		status.textContent = ""
		upload.disabled = true
		try { store.setImage(await openImage(chosen)) } catch { status.textContent = `${chosen.name} isn't an image that can be opened.` }
		upload.disabled = false
	} })
	const upload = h("button", { type: "button", class: "button", onclick: () => file.click() })
	const fit = h("button", { type: "button", class: "button", title: "Show all of it, the right way up and in shape", onclick: () => store.setImage(store.image) }, "Fit")
	const remove = h("button", { type: "button", class: "button", title: "Go back to the noise", onclick: () => store.setImage(null) }, "Remove")
	const name = h("span", { class: "file" }), status = h("p", { class: "status", role: "status" }), hint = h("p", { class: "hint" })
	const row = h("div", { class: "row image" }, h("div", { class: "label" }, "Image"), name, upload, fit, remove, file)
	const invert = toggle({ label: "Invert", hint: "Swaps its dark and light, so its bright parts get the darker shades", get: () => store.invert, set: on => store.setInvert(on) })
	return { el: h("div", {}, row, invert.el, status, hint), refresh: () => {
		const { image, noise3D } = store
		invert.refresh()
		row.hidden = status.hidden = noise3D
		invert.el.hidden = noise3D || !image
		name.hidden = fit.hidden = remove.hidden = !image
		name.textContent = name.title = image?.name ?? ""
		upload.textContent = image ? "Replace" : "Upload an image"
		hint.textContent = noise3D ? "Turn this off to use an image of your own as the pattern."
			: store.invert ? "Used as the pattern in place of the noise, inverted: its bright parts get the darker shades, and its dark parts the lighter ones."
			: "Used as the pattern in place of the noise: its dark parts get the darker shades, and its bright parts the lighter ones."
	} }
}

// The whole pattern, in its shades, to choose which part of it shows
const patternPad = () => {
	const map = h("canvas"), spot = h("div", { class: "spot" }), pad = h("div", { class: "pad", "aria-hidden": "true" }, map, spot)
	onDrag(pad, (x, y) => store.setFields({ offsetX: rounded(FIELDS.get("offsetX"), clamp(x, 0, 1)), offsetY: rounded(FIELDS.get("offsetY"), clamp(y, 0, 1)) }))
	let drawn = ""
	return { el: h("div", { class: "visual pad-box" }, pad, h("p", { class: "hint" }, "Drag over the pattern to choose the part the star's in.")), refresh: () => {
		const { level = 0, lowestAt = 0, highestAt = 0 } = store.look, BLACK = { x: 0, y: 0, z: 0 }
		const shades = ["lowest", "low", "high", "highest"].map(name => store.look[name] ?? BLACK), key = shades.map(toHex) + [level, lowestAt, highestAt, store.noise3D || store.image?.id + store.invert].join()
		if (key !== drawn) {
			drawn = key
			// Of the cube, its first layer, which the middle of the ball is in
			const { size: n, data } = store.noise3D ? NOISE_3D : store.imageNoise ?? NOISE
			map.width = map.height = n
			const c = map.getContext("2d"), image = c.createImageData(n, n)
			for (let i = 0; i < n * n; i++) {
				const v = (data[i] / 255 * 2 - 1) * 1.5 + level, s = shades[v < -lowestAt ? 0 : v < 0 ? 1 : v < highestAt ? 2 : 3]
				const at = ((n - 1 - floor(i / n)) * n + i % n) * 4
				image.data[at] = s.x * 255; image.data[at + 1] = s.y * 255; image.data[at + 2] = s.z * 255; image.data[at + 3] = 255
			}
			c.putImageData(image, 0, 0)
		}
		spot.style.left = `${(store.look.offsetX ?? 0) * 100}%`; spot.style.bottom = `${(store.look.offsetY ?? 0) * 100}%`
	} }
}

// The ring from its middle outwards, whose edges can be dragged. Its steps are finer the nearer and
// narrower it is (surface.js), so the bar is too: a radius r is at RING_SCALE (2 ** (RING_GROWTH * at) - 1)
// from 0 to 1 along it, half way being 4 radii and all of it 32, past the furthest a ring reaches
const RING_SCALE = 2 / 3, RING_GROWTH = 2 * log2(7)
const ringAt = r => log2(max(r, 0) / RING_SCALE + 1) / RING_GROWTH, ringRadius = at => RING_SCALE * (2 ** (RING_GROWTH * at) - 1)
const ringBar = () => {
	const band = h("div", { class: "ring-band" }), inner = h("div", { class: "handle" }), outer = h("div", { class: "handle" })
	const planet = h("div", { class: "planet", style: `width: ${ringAt(1) * 100}%` })
	const bar = h("div", { class: "ring-bar" }, planet, band, inner, outer)
	const FROM = FIELDS.get("ringFrom"), WIDTH = FIELDS.get("ringWidth"), FARTHEST = FROM.unpack(FROM.hi)
	const edges = () => { const from = rounded(FROM, store.look.ringFrom ?? 1); return [from, from + rounded(WIDTH, store.look.ringWidth)] }
	let held = 0
	onDrag(bar, (x, _, e, first) => {
		const at = clamp(x, 0, 1), v = ringRadius(at), [from, to] = edges()
		if (first) held = abs(at - ringAt(from)) < abs(at - ringAt(to)) ? 0 : 1
		// Its other edge stays where it is, as near as the width's steps let it: the width's worked out from
		// where the inner edge is once it's rounded, as the two are rounded apart
		const start = held ? from : rounded(FROM, clamp(v, 1, min(to, FARTHEST)))
		store.setFields({ ringFrom: start, ringWidth: rounded(WIDTH, max((held ? v : to) - start, 0)) })
	})
	return { el: h("div", { class: "visual" }, bar, h("p", { class: "hint" }, "Drag the ring's edges, from the star's middle on the left.")), refresh: () => {
		const [from, to] = edges().map(v => min(ringAt(v), 1) * 100)
		inner.style.left = `${from}%`; outer.style.left = `${to}%`
		band.style.left = `${from}%`; band.style.width = `${to - from}%`
		band.style.background = toLongHex(store.look.ringColor ?? { x: .5, y: .5, z: .5 })
		band.style.opacity = store.look.ringAlpha ?? 0
	} }
}

// ---- The parts of the panel

const PARTS = {
	generate: ["Generate", () => [
		section("Recipe", "Category and modifiers, * and a seed, a color, then anything you've changed by hand.", recipeBox(),
			fixed(h("div", { class: "buttons" }, h("button", { type: "button", class: "button main", onclick: store.randomize }, icon(ICONS.dice), "Surprise me"))), seedRow()),
		section("Color", null, picker({ get: () => store.recipe.color, set: color => store.setRecipe({ color }), swatches: () => ["#ee5522", "#ffb070", "#ffe9a8", "#8fb8ff", "#6a5cff", "#55cc88"] })),
		section("Category", null, categories()),
		section("Modifiers", null,
			scale(0, "-", "+", ["Contrast", "How far apart its shades are", "Much less", "Less", "More", "Much more"]),
			scale(1, "<", ">", ["Spin", "How fast it turns", "10 times slower", "3 times slower", "3 times faster", "10 times faster"]),
			scale(2, "|", "=", ["Stretch", "How long shapes are along the equator", "Much shorter", "Shorter", "Longer", "Much longer"]),
			scale(3, "^", "&", ["Detail", "How fine its shapes are", "Much bolder", "Bolder", "Finer", "Much finer"]),
			modifier(4, "Ring", "Black holes already have one", [["", "Auto", "As its category is"], ["/", "Thin", "A thin ring"], ["//", "Wide", "A wide ring with bands"], ["\\", "Hot", "A thin glowing ring"], ["\\\\", "Blazing", "A wide glowing ring"]], () => !isHole()),
			choice({
				label: "Clouds", hint: "Not for black holes", enabled: () => !isHole(), get: () => cloudMark()[0] ?? "", set: v => setClouds(v && v !== "!" && cloudMark().length > 1 ? v + v : v),
				options: [["", "Auto", "As its category is"], ["!", "None", "No clouds (!)"], [".", "White", "White clouds (.)"], [",", "Tinted", "Clouds tinted by its color (,)"], [":", "Dark", "Dark clouds (:)"], [";", "Black", "Nearly black clouds (;)"]].map(([value, label, title]) => ({ value, label, title })),
			}),
			choice({
				label: "Cloud cover", hint: "How much of it they cover", enabled: () => !isHole() && !["", "!"].includes(cloudMark()), get: () => cloudMark().length > 1, set: thick => setClouds(cloudMark()[0].repeat(thick ? 2 : 1)),
				options: [{ value: false, label: "Some" }, { value: true, label: "Most" }],
			})),
		section("Changed by hand", null, overrideList()),
	]],
	colors: ["Colors", () => [
		section("Shades", "Flat shades, from the pattern's lowest parts to its highest.", shadeBar(), fields("lowest low high highest")),
		section("Balance", null, fields("level lowestAt highestAt")),
		section("Smoothing", "Blends the shades, and softens the edges of ice, clouds and a corona's flares.", fields("smoothing sharpLine")),
	]],
	pattern: ["Pattern", () => [
		section("Noise", null, toggle({
			label: "Use 3D noise", hint: "The pattern goes all the way round without a seam. Off, it's flat, and mirrored on the far side",
			get: () => store.noise3D, set: on => store.setNoise3D(on),
		}), imageRow()),
		section("Place", null, patternPad(), fields("offsetX offsetY")),
		section("Shape", null, fields("noiseScale stretch")),
		section("Turning", null, dial({
			label: "Drag to lean its axis.", line: true, get: () => 90 + rounded(FIELDS.get("tilt"), store.look.tilt),
			// Either end of it can be dragged
			set: v => store.setFields({ tilt: rounded(FIELDS.get("tilt"), ((v - 90 + 90) % 180 + 180) % 180 - 90) }),
		}), fields("tilt speed drift")),
	]],
	ground: ["Ground", () => [section("Ice", null, fields("ice iceColor iceRough")), section("Desert", "In the Highlights color.", fields("desert"))]],
	clouds: ["Clouds", () => [section(null, null, fields("clouds cloudColor cloudAlpha cloudScale"), fields("drift"))]],
	light: ["Light", () => [
		section("Glow", null, fields("haze atmo corona")),
		section("Shadow", null, dial({
			label: "Drag to where the light comes from.", get: () => rounded(FIELDS.get("lightAngle"), store.look.lightAngle) * 360,
			set: v => store.setFields({ lightAngle: round(((v / 360) % 1 + 1) % 1 * 16) % 16 / 16 }),
		}), fields("lightAngle shadow")),
	]],
	ring: ["Ring", () => [
		section(null, "Around the equator. It shows once its opacity is above 0.", ringBar(), fields("ringAlpha ringColor ringFrom ringWidth ringThick")),
		section("Bands", "Only rings that aren't hot have them, so changing these cools it.", fields("ringCount ringBands")),
		section("Heat", "Makes it a glowing disk, like a black hole's.", fields("ringHeat ringDoppler ringFlow ringLens")),
	]],
	space: ["Space", () => [
		section("Background", null, skyColor(null, "color", "Color", "What's behind everything"), setting(null, "drift", "Drift", "How fast it moves by itself")),
		section("Stars", null, skyToggle("stars", "Show stars"), setting("stars", "count", "How many", "In each 1000 by 1000 pixels", 1), setting("stars", "size", "Size"), setting("stars", "brightness", "Brightness"),
			setting("stars", "bright", "Bright ones", "How many are much brighter than the rest"), setting("stars", "colors", "Color", "How strong their colors are"),
			setting("stars", "band", "Band", "How many gather in a band across the sky"), setting("stars", "twinkle", "Twinkle"), setting("stars", "seed", "Seed", "", 1), skySeed("stars")),
		section("Nebulae", null, skyToggle("nebulae", "Show nebulae"), skyColor("nebulae", "colorA", "First color", "One end of each"), skyColor("nebulae", "colorB", "Second color", "The other end of each"),
			setting("nebulae", "count", "How many", "", 1), setting("nebulae", "opacity", "Brightness"), setting("nebulae", "size", "Size"), setting("nebulae", "spread", "Length", "How drawn out each one is"),
			setting("nebulae", "detail", "Detail", "How many smaller puffs are around each bigger one", 1), setting("nebulae", "dust", "Dust", "How much dark dust is in front"), setting("nebulae", "seed", "Seed", "", 1), skySeed("nebulae")),
		fixed(h("button", { type: "button", class: "button", onclick: () => store.setSky(structuredClone(SKY_DEFAULTS)) }, "Reset the background")),
	]],
}

// ---- All of it as JSON5

const MODES = {
	look: { label: "All fields", hint: "Every field, as it's drawn. Changed ones are highlighted.", write: () => showLook(store.look), read: text => store.setRecipe({ overrides: parseLook(text, store.generated) }, "json") },
	recipe: { label: "Recipe", hint: "What it's made from, with only what you changed.", write: () => store.text, read: text => store.setRecipe(parseRecipe(text), "json") },
	packed: { label: "Packed", hint: "The same fields as whole numbers, as the shader gets them.", write: () => showPacked(store.look), read: text => store.setRecipe({ overrides: parseLook(text, store.generated) }, "json") },
	space: { label: "Space", hint: "The background's settings.", write: () => showSettings(store.sky), read: text => store.setSky(parseSettings(text, SKY_DEFAULTS), "json") },
}
// In a recipe, // is a modifier, not a comment
const TOKENS = /(\/\/.*)|("(?:[^"\\]|\\.)*"?)|([A-Za-z_]\w*)(?=\s*:)|(#[0-9a-f]+)|(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?|true|false)/gi
const RECIPE_TOKENS = new RegExp(TOKENS.source.replace("\\/\\/.*", "^\\b$"), "gi")
const painter = tokens => text => {
	const out = []
	let last = 0
	for (const m of text.matchAll(tokens)) {
		const [all, comment, string, key, hex] = m
		out.push(text.slice(last, m.index))
		const el = h("span", { class: comment ? "comment" : string || hex ? "string" : key ? store.isEdited(key) ? "key changed" : "key" : "value" }, all)
		const c = string ? fromHex(string.slice(1, -1)) : hex ? fromHex(hex) : null
		if (c) el.style.setProperty("--color", toLongHex(c)), el.classList.add("is-color")
		out.push(el)
		last = m.index + all.length
	}
	out.push(text.slice(last))
	return out
}
const paint = painter(TOKENS), paintRecipe = painter(RECIPE_TOKENS)

const jsonPanel = () => {
	let mode = "look"
	const box = codeBox({ label: "JSON5", rows: 8, paint: text => (mode === "recipe" ? paintRecipe : paint)(text), write: () => MODES[mode].write(), read: text => MODES[mode].read(text) })
	const hint = h("p", { class: "hint" }), tabs = Object.entries(MODES).map(([key, { label }]) => h("button", { type: "button", onclick: () => choose(key) }, label))
	const choose = key => {
		mode = key
		hint.textContent = MODES[key].hint
		tabs.forEach((b, i) => b.setAttribute("aria-pressed", Object.keys(MODES)[i] === key))
		box.refresh()
	}
	const copy = h("button", { type: "button", class: "button", onclick: async () => {
		copy.textContent = await copyText(MODES[mode].write()) ? "Copied" : "Can't copy"
		setTimeout(() => { copy.textContent = "Copy" }, 1500)
	} }, "Copy")
	choose(mode)
	// Shows the background's settings while its part of the panel is on
	const follow = part => {
		if ((part === "space") !== (mode === "space")) choose(part === "space" ? "space" : "look")
	}
	return { el: h("div", { class: "json" }, h("header", {}, h("h2", {}, "JSON5"), h("div", { class: "segments" }, tabs), hint, copy), box.el), refresh: box.refresh, follow }
}

// How far below the top of what's scrolled a part has to get to be the one that's on
const REACHED = 60
/** Puts the editor in panel, and the JSON5 in dock: every part one after the other, with buttons that scroll to each */
export const startEditor = (panel, dock) => {
	const json = jsonPanel(), widgets = [], parts = {}, buttons = {}
	dock.append(json.el)
	for (const [key, [label, make]] of Object.entries(PARTS)) {
		const list = make()
		widgets.push(...list)
		parts[key] = h("div", { class: "part", id: `part-${key}` }, h("h2", {}, label), list.map(w => w.el))
		buttons[key] = h("button", { type: "button", onclick: () => go(key) }, icon(ICONS[key]), label)
		buttons[key].dataset.part = key
	}
	const body = h("div", { class: "parts" }, Object.values(parts)), nav = h("nav", { "aria-label": "Scroll to" }, Object.values(buttons))
	panel.append(nav, body)

	// The part a button's scrolling to stays on until it's scrolled by hand, even if it can't get to the top
	let on = null, aimed = null
	const mark = key => {
		if (key === on) return
		on = key
		for (const [name, b] of Object.entries(buttons)) b.setAttribute("aria-current", name === key)
		// On narrow screens the buttons scroll sideways
		const b = buttons[key]
		nav.scrollTo({ left: b.offsetLeft - nav.offsetLeft + (b.offsetWidth - nav.clientWidth) / 2 })
		json.follow(key)
	}
	const go = key => {
		aimed = key
		mark(key)
		parts[key].scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
	}
	const follow = () => {
		if (aimed) return
		const box = body.getBoundingClientRect(), bar = nav.getBoundingClientRect(), names = Object.keys(parts)
		const line = (bar.width > 200 ? bar.bottom : box.top) + REACHED
		const ended = body.scrollHeight > body.clientHeight + 1 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2
		mark(ended ? names.at(-1) : names.findLast(name => parts[name].getBoundingClientRect().top <= line) ?? names[0])
	}
	// Either the panel scrolls, or on narrow screens the page
	document.addEventListener("scroll", follow, { capture: true, passive: true })
	for (const type of ["wheel", "touchmove", "pointerdown", "keydown"]) body.addEventListener(type, () => { aimed = null }, { passive: true })

	store.onChange(source => {
		for (const w of widgets) w.refresh()
		json.refresh(source === "json")
	})
	for (const w of widgets) w.refresh()
	mark("generate")
}

const WIDTH_KEY = "star-editor-panel", WIDTH = 468, LEAST = 420, STAGE_LEAST = 360
/** Makes the panel's left edge something to drag, or move with the arrow keys, or double click for its first width */
export const startResizing = panel => {
	let width = WIDTH
	const edge = h("div", { class: "edge", tabIndex: 0, role: "separator", title: "Drag to resize, double click to reset", "aria-orientation": "vertical", "aria-label": "Panel width", "aria-valuemin": LEAST })
	const set = (v, save = true) => {
		const most = max(innerWidth - STAGE_LEAST, LEAST)
		width = round(clamp(v, LEAST, most))
		document.body.style.setProperty("--panel", `${width}px`)
		edge.setAttribute("aria-valuenow", width)
		edge.setAttribute("aria-valuemax", most)
		if (save) try { localStorage.setItem(WIDTH_KEY, width) } catch {}
	}
	let wanted = WIDTH
	try { wanted = +localStorage.getItem(WIDTH_KEY) || WIDTH } catch {}
	set(wanted, false)
	// A smaller window only makes it narrower until it's bigger again
	addEventListener("resize", () => set(wanted, false))
	const choose = v => { set(v); wanted = width }
	let grab = 0
	onDrag(edge, (x, y, e, first) => {
		if (first) grab = width + e.clientX
		else choose(grab - e.clientX)
	})
	edge.addEventListener("dblclick", () => choose(WIDTH))
	edge.addEventListener("keydown", e => {
		const by = { ArrowLeft: 16, ArrowRight: -16 }[e.key]
		if (!by) return
		e.preventDefault()
		choose(width + by)
	})
	panel.append(edge)
}
