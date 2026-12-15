/// <reference path="../types/gamma-global.d.ts" />

// What's being edited: the star's recipe and the background's settings, with undo

import { FIELDS, makeSurface } from "./surface.js"
import { CATEGORIES, MODIFIER_GROUPS, generateLook } from "./gen.js"
import { MODIFIER_OPTIONS, parseRecipe, parseSettings, sameValue, showRecipe, showSettings, withModifier } from "./format.js"
import { SKY_DEFAULTS } from "./sky.js"
import { imageOf, invertImage, keepImage, reopenImage } from "./images.js"
import { keepSaved, loadSaved } from "./saved.js"

const SAVE_KEY = "star-editor", SAVED = ["recipe", "sky", "noise3D", "image", "invert"], FIRST = "gas//*42 #e52"
// How long after a change it can be undone to, so a whole drag is one, in ms
const SETTLE = 350, MOST_UNDOS = 200

const pick = list => list[floor(random() * list.length)]
const fromHue = (h, s, l) => {
	const part = n => { const k = (n + h * 12) % 12; return l - s * min(l, 1 - l) * max(-1, min(k - 3, 9 - k, 1)) }
	return { x: part(0), y: part(8), z: part(4) }
}

class Store {
	/** { category, modifiers, seed, color, overrides (fields different from what the rest makes up) } */
	recipe = parseRecipe(FIRST)
	sky = structuredClone(SKY_DEFAULTS)
	/** Whether the surface's noise is 3D, without a seam */
	noise3D = true
	// The id of the image in place of the flat noise, or null
	#image = null
	// Whether its dark and light are swapped
	#invert = false
	/** The look the recipe makes up without its overrides, then with them, and that one's surface */
	generated = null
	look = null
	surface = null
	#listeners = []
	#undos = []
	#redos = []
	#last = ""
	#timer = 0

	constructor() {
		this.#read(loadSaved(SAVE_KEY, SAVED))
		this.#readLink()
		this.#make()
		this.#last = this.#write()
		if (this.#image) this.#reopen(this.#image)
		addEventListener("hashchange", () => {
			if (this.#readLink()) this.#changed()
		})
	}
	async #reopen(id) {
		const image = await reopenImage(id)
		if (image && this.#invert) await invertImage(image)
		if (this.#image !== id) return
		if (!image) {
			this.#image = null
			this.#last = this.#write()
		}
		this.#changed()
	}
	#readLink() {
		try {
			const text = decodeURIComponent(location.hash.slice(1))
			if (!text || text === this.text) return false
			this.recipe = parseRecipe(text)
			return true
		} catch { return false }
	}
	#read(saved) {
		try { this.recipe = parseRecipe(saved.recipe) } catch {}
		try { this.sky = parseSettings(saved.sky, SKY_DEFAULTS) } catch {}
		this.noise3D = saved?.noise3D ?? true
		this.#image = saved?.image ?? null
		this.#invert = !!saved?.invert
	}
	#write() { return JSON.stringify({ recipe: this.text, sky: showSettings(this.sky), noise3D: this.noise3D, image: this.#image, invert: this.#invert }) }
	#make() {
		const { category, modifiers, seed, color, overrides } = this.recipe
		this.generated = generateLook(category, modifiers, color, seed)
		this.look = { ...this.generated, ...overrides }
		this.surface = makeSurface(color, this.look, this.noise3D, this.imageNoise)
	}
	#changed(source = null) {
		this.#make()
		for (const cb of this.#listeners) cb(source)
		clearTimeout(this.#timer)
		this.#timer = setTimeout(this.#settle, SETTLE)
	}
	#save(now) {
		keepSaved(SAVE_KEY, JSON.parse(now))
		keepImage(this.#image)
		history.replaceState(null, "", "#" + encodeURIComponent(this.text))
	}
	#settle = () => {
		clearTimeout(this.#timer)
		const now = this.#write()
		if (now === this.#last) return
		this.#undos.push(this.#last)
		if (this.#undos.length > MOST_UNDOS) this.#undos.shift()
		this.#redos.length = 0
		this.#last = now
		this.#save(now)
	}
	#go(from, to) {
		this.#settle()
		if (!from.length) return
		to.push(this.#last)
		this.#last = from.pop()
		this.#read(JSON.parse(this.#last))
		this.#changed()
		this.#save(this.#last)
	}
	undo = () => this.#go(this.#undos, this.#redos)
	redo = () => this.#go(this.#redos, this.#undos)

	/** The recipe, as text */
	get text() { return showRecipe(this.recipe, this.generated ?? generateLook(this.recipe.category, this.recipe.modifiers, this.recipe.color, this.recipe.seed)) }

	/** cb(source) is called after each change, source being what made it, if it said */
	onChange(cb) { this.#listeners.push(cb) }
	setRecipe(change, source) {
		this.recipe = { ...this.recipe, ...change }
		this.#changed(source)
	}
	setNoise3D(on) {
		this.noise3D = on
		this.#changed()
	}
	/** The image in place of the flat noise (see images.js), or null. It's kept, but not used, while the noise is 3D */
	get image() { return imageOf(this.#image) }
	/** Whether the image's dark and light are swapped */
	get invert() { return this.#invert }
	/** The image's noise, inverted or not, for makeSurface(), or null */
	get imageNoise() {
		const image = this.image
		return image && (this.#invert && image.inverted || image.noise)
	}
	/** Swaps the image's dark and light, or not, once that's been made */
	async setInvert(on) {
		const image = this.image
		if (on && image) await invertImage(image)
		if (this.image !== image) return
		this.#invert = on
		this.#changed()
	}
	/** Uses an image, showing all of it, or with null, goes back to the noise, and to the place it was seen at if that hasn't been changed */
	setImage(image) {
		const { fit } = (image ?? this.image).noise, overrides = { ...this.recipe.overrides }
		for (const name in fit) {
			if (image) overrides[name] = fit[name]
			else if (name in overrides && sameValue(FIELDS.get(name), overrides[name], fit[name])) delete overrides[name]
		}
		// A new one starts the right way round
		if (image?.id !== this.#image) this.#invert = false
		this.#image = image?.id ?? null
		this.setRecipe({ overrides })
	}
	setSky(sky, source) {
		this.sky = sky
		this.#changed(source)
	}

	/** Whether a field's different from what the recipe makes up without its overrides */
	isEdited(name) { return name in this.recipe.overrides && !sameValue(FIELDS.get(name), this.look[name], this.generated[name]) }
	get edited() { return Object.keys(this.recipe.overrides).filter(name => this.isEdited(name)) }
	setFields(fields, source) { this.setRecipe({ overrides: { ...this.recipe.overrides, ...fields } }, source) }
	resetField(name) {
		const { [name]: _, ...overrides } = this.recipe.overrides
		this.setRecipe({ overrides })
	}

	newSeed = () => this.setRecipe({ seed: floor(random() * 10000) })
	randomize = () => {
		let modifiers = ""
		MODIFIER_GROUPS.forEach((_, i) => {
			if (random() < .22) modifiers = withModifier(modifiers, i, pick(MODIFIER_OPTIONS[i].slice(1)))
		})
		this.setRecipe({
			category: pick(Object.keys(CATEGORIES)), modifiers, seed: floor(random() * 10000), overrides: {},
			color: fromHue(random(), 1, .55 + .35 * random()),
		})
	}
}
export const store = new Store()
