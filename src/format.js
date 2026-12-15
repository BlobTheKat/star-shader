/// <reference path="../types/gamma-global.d.ts" />

// Looks as text. A recipe is what one's made up from, on one line, e.g
//     gas//*42 #e52 { level: 0.12, ringColor: "#fc8" }
// a category and its modifiers (gen.js), * and its seed (left out if it's 0), its color, and the fields
// that are different from what those make up, as JSON5. Or a look can be written whole, as JSON5 too, by its
// fields' names, or packed (packLook())

import { parse as parseJSON5 } from "../vendor/tinyjson5.min.js"
import { FIELD_GROUPS, FIELDS, packValue, packLook, unpackLook } from "./surface.js"
import { CATEGORIES, MODIFIER_GROUPS } from "./gen.js"

const hexByte = v => round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")
/** A color, { x, y, z }, as "#rrggbb", or "#rgb" if that's the same */
export const toHex = ({ x, y, z }) => {
	const s = hexByte(x) + hexByte(y) + hexByte(z)
	return "#" + (s[0] === s[1] && s[2] === s[3] && s[4] === s[5] ? s[0] + s[2] + s[4] : s)
}
/** The same, always as "#rrggbb" */
export const toLongHex = ({ x, y, z }) => "#" + hexByte(x) + hexByte(y) + hexByte(z)
/** The color for "#rgb" or "#rrggbb", with or without the #, or null if it isn't one */
export const fromHex = text => {
	let s = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(`${text}`.trim())?.[1]
	if (!s) return null
	if (s.length === 3) s = s.replace(/./g, "$&$&")
	const n = parseInt(s, 16)
	return { x: (n >> 16) / 255, y: (n >> 8 & 255) / 255, z: (n & 255) / 255 }
}

const BLACK = { x: 0, y: 0, z: 0 }
/** The value of a field as it's drawn: rounded to what its bits can hold */
export const rounded = (f, v) => {
	const to = v => f.unpack(packValue(f, v))
	if (!f.isColor) return to(v ?? 0)
	v ??= BLACK
	return { x: to(v.x), y: to(v.y), z: to(v.z) }
}
/** Whether two values of a field are drawn the same */
export const sameValue = (f, a, b) => {
	a = rounded(f, a); b = rounded(f, b)
	return f.isColor ? a.x === b.x && a.y === b.y && a.z === b.z : a === b
}
/** A field's value as JSON5: a color as a string, a number with as few digits as still give the same one */
export const showValue = (f, v) => {
	v = rounded(f, v)
	if (f.isColor) return `"${toHex(v)}"`
	const n = packValue(f, v)
	for (let digits = 2; digits < 8; digits++) {
		const short = +v.toPrecision(digits)
		if (packValue(f, short) === n) return `${short}`
	}
	return `${v}`
}

const readValue = (f, v) => {
	if (f.isColor) {
		const color = typeof v === "string" ? fromHex(v) : null
		if (!color) throw new Error(`${f.name} should be a color, like "#e52"`)
		return color
	}
	if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${f.name} should be a number`)
	return v
}
// The fields in text, an object by their names, or by their short names if packed
const readFields = text => {
	let v
	try { v = parseJSON5(text) } catch (e) { throw new Error(`Not quite JSON5 yet: ${e.message.split("\n")[0].replace(/^JSON5: /, "")}`) }
	if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Should be { fields }")
	const look = {}, packed = {}
	for (const [name, value] of Object.entries(v)) {
		const f = FIELDS.get(name)
		if (f) look[name] = readValue(f, value)
		else packed[name] = value
	}
	return Object.assign(look, unpackLook(packed))
}

/** Each group of modifiers' options: none, then each of its modifiers once and twice ("!" only once) */
export const MODIFIER_OPTIONS = MODIFIER_GROUPS.map(group => ["", ...[...group].flatMap(m => m === "!" ? [m] : [m, m + m])])
/** Which of group i's options modifiers has (the first, if it has more) */
export const modifierIn = (modifiers, i) => {
	for (const m of modifiers) if (MODIFIER_GROUPS[i].includes(m)) return m.repeat(m === "!" ? 1 : min(modifiers.split(m).length - 1, 2))
	return ""
}
/** modifiers with group i's option set to option, in order, with only one for each group */
export const withModifier = (modifiers, i, option) => MODIFIER_GROUPS.map((_, j) => j === i ? option : modifierIn(modifiers, j)).join("")

const HEAD = /^([a-z]+)([-+<>=|&^/\\.,:;!]*)(?:\*(\d*))?$/i
/** The recipe text says: { category, modifiers, seed, color, overrides }. Throws an Error saying what's wrong, if it is */
export const parseRecipe = text => {
	const brace = text.indexOf("{"), words = (brace < 0 ? text : text.slice(0, brace)).trim().split(/\s+/)
	const [, name, modifiers, seedText] = HEAD.exec(words[0]) ?? []
	if (!name) throw new Error("Should start with a category, like gas//*42")
	const category = name.toLowerCase()
	if (!Object.hasOwn(CATEGORIES, category)) throw new Error(`There's no category "${category}"`)
	let color = null, seed = seedText ? +seedText : 0
	for (const word of words.slice(1)) {
		if (word[0] === "#" && !color) {
			color = fromHex(word)
			if (!color) throw new Error(`${word} isn't a color, like #e52`)
		} else if (/^\*\d*$/.test(word)) seed = +word.slice(1)
		else throw new Error(`Not sure what "${word}" is`)
	}
	if (seed >= 2 ** 32) throw new Error("The seed should be less than 4294967296")
	return {
		category, modifiers: withModifier(modifiers, -1), seed, color: color ?? { x: 1, y: 1, z: 1 },
		overrides: brace < 0 ? {} : readFields(text.slice(brace)),
	}
}
// The fields of look that aren't drawn as base's are
const differences = (look, base) => Object.keys(look).filter(name => !sameValue(FIELDS.get(name), look[name], base[name]))
/** A recipe as text, generated being the look it makes up without its overrides */
export const showRecipe = ({ category, modifiers, seed, color, overrides }, generated) => {
	const fields = differences(overrides, generated).map(name => `${name}: ${showValue(FIELDS.get(name), overrides[name])}`)
	return `${category}${modifiers}*${seed || ""} ${toHex(color)}${fields.length ? ` { ${fields.join(", ")} }` : ""}`
}

/** A look, whole, as JSON5, a line for each group of fields */
export const showLook = look => `{\n${Object.entries(FIELD_GROUPS).map(([group, fields]) =>
	`\t// ${group}\n\t${fields.map(f => `${f.name}: ${showValue(f, look[f.name])}`).join(", ")},\n`).join("")}}`
/** A look packed (packLook()), as JSON5 */
export const showPacked = look => `{ ${Object.entries(packLook(look)).map(([key, n]) => `${key}: ${n}`).join(", ")} }`
/** What a look (whole or not, packed or not) has that generated doesn't, as a recipe's overrides */
export const parseLook = (text, generated) => {
	const look = readFields(text)
	return Object.fromEntries(differences(look, generated).map(name => [name, look[name]]))
}

/** An object of numbers, booleans and strings, in groups, as JSON5, a line for each */
export const showSettings = settings => `{\n${Object.entries(settings).map(([group, v]) => `\t${group}: ${typeof v !== "object" ? JSON.stringify(v)
	: `{ ${Object.entries(v).map(([key, v]) => `${key}: ${JSON.stringify(v)}`).join(", ")} }`},\n`).join("")}}`
/** Those settings back, each left out, or nothing like the one in defaults, being that one */
export const parseSettings = (text, defaults) => {
	let read
	try { read = parseJSON5(text) } catch (e) { throw new Error(`Not quite JSON5 yet: ${e.message.split("\n")[0].replace(/^JSON5: /, "")}`) }
	const merge = (v, like, path) => {
		if (v === undefined) return structuredClone(like)
		if (typeof v !== typeof like || v === null || Array.isArray(v)) throw new Error(`${path || "It"} should be ${typeof like === "object" ? "{ settings }" : `a ${typeof like}`}`)
		if (typeof like === "string" && !fromHex(v)) throw new Error(`${path} should be a color, like "#e52"`)
		if (typeof like !== "object") return v
		for (const key in v) if (!Object.hasOwn(like, key)) throw new Error(`There's no setting "${key}"`)
		return Object.fromEntries(Object.keys(like).map(key => [key, merge(v[key], like[key], path ? `${path}.${key}` : key)]))
	}
	return merge(read, defaults, "")
}
