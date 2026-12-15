/// <reference path="../types/gamma-global.d.ts" />

// What's behind the star: small stars, and nebulae, made up from their settings and seeds. Nothing's
// drawn over the whole screen: each star is a dot of its own, and each nebula is a lot of soft puffs, big
// ones with smaller ones around them, with darker puffs of dust in front

import { fromHex } from "./format.js"

export const SKY_DEFAULTS = {
	color: "#05060d",
	stars: { show: true, count: 900, size: 1, brightness: .8, bright: .25, colors: .6, band: .35, twinkle: .35, seed: 1 },
	nebulae: { show: true, count: 4, size: 1, detail: 4, spread: 1, opacity: .5, colorA: "#3b4fd8", colorB: "#c2387f", dust: .35, seed: 1 },
	drift: .2,
}
/** The most each number can be (and the least, if it isn't 0) */
export const SKY_LIMITS = {
	stars: { count: [0, 4000], size: [.3, 3], brightness: [0, 1.5], bright: [0, 1], colors: [0, 1], band: [0, 1], twinkle: [0, 1], seed: [0, 9999] },
	nebulae: { count: [0, 12], size: [.3, 2.5], detail: [0, 7], spread: [.2, 2.5], opacity: [0, 1], dust: [0, 1], seed: [0, 9999] },
	drift: [0, 2],
}

// A dot with a clean edge and a halo. param1: (its radius, how bright its halo is), the quad's being 1
const DOT = Shader(`void main(){
	float d = length(pos * 2. - 1.), w = fwidth(d), halo = max(1. - d, 0.);
	color = param0 * (clamp((param1.x - d) / w + .5, 0., 1.) + param1.y * halo * halo * halo);
}`, { params: [VEC4, VEC2] })
// A soft puff. So many faint ones add up that rounding each to 8 bits would show as steps, so it's rounded
// up or down at random by how far it is between, which evens out. param1: a random number for each puff
const PUFF = Shader(`void main(){
	vec2 p = pos * 2. - 1.;
	float a = max(1. - dot(p, p), 0.);
	float r = fract(sin(dot(gl_FragCoord.xy + param1 * 61., vec2(12.9898, 78.233))) * 43758.5453);
	color = floor(param0 * a * a * a * 255. + r) / 255.;
}`, { params: [VEC4, FLOAT] })

const randomFrom = seed => {
	const next = (from = 0, to = 1) => {
		seed = seed + 0x9E3779B9 | 0
		let n = imul(seed ^ seed >>> 16, 0x21F0AAAD)
		n = imul(n ^ n >>> 15, 0x735A2D97)
		return from + (to - from) * ((n ^ n >>> 15) >>> 0) / 2 ** 32
	}
	// Around 0, with a deviation of 1
	next.normal = () => sqrt(-2 * log(1 - next())) * cos(next(0, PI2))
	return next
}
const wrap = x => x - floor(x)
// It's laid out at a size of its own, in CSS pixels, rather than the screen's, so resizing only shows more or
// less of it, around the middle. Stars repeat every STAR_TILE pixels (count being how many in each), and nebulae
// every NEBULA_TILE, their sizes being in UNITs, as is how far it's moved
const STAR_TILE = 1000, NEBULA_TILE = 2000, UNIT = 800
// Calls cb(at) for each copy of something r across, at at and every tile from there, that's in 0 to size
const copies = (at, r, tile, size, cb) => {
	for (let v = wrap((at + r) / tile) * tile - r; v - r < size; v += tile) cb(v)
}
const within = ([least, most], v) => clamp(v, least, most)

// Stars' colors, from coolest to hottest
const TINTS = ["#ff9d6e", "#ffc98f", "#fff1d6", "#ffffff", "#cfdcff", "#9dbcff"].map(fromHex)
const makeStars = settings => {
	const s = Object.fromEntries(Object.entries(SKY_LIMITS.stars).map(([key, limits]) => [key, within(limits, settings[key])]))
	const rand = randomFrom(s.seed), angle = rand(-.7, .7), middle = rand(.3, .7), stars = []
	for (let i = 0; i < floor(s.count); i++) {
		// The same amount of random numbers for each, so changing one setting doesn't move them
		let x = rand(), y = rand()
		const inBand = rand(), across = rand.normal() * .09, magnitude = rand(), tint = rand(), depth = rand(), phase = rand(0, PI2), rate = rand(.6, 2.6)
		// A wave, which goes on unbroken where the tile repeats
		if (inBand < s.band) y = wrap(middle + sin((x + middle) * PI2) * angle * .25 + across)
		// Few are bright
		const m = magnitude ** (9 - 7 * s.bright), c = TINTS[floor(tint * TINTS.length)], light = min((.22 + .78 * m) * s.brightness, 1.2)
		stars.push({
			x, y, depth: .25 + .75 * depth * depth, r: (.45 + 1.25 * m) * s.size, halo: m * .55, phase, rate,
			red: (1 + (c.x - 1) * s.colors) * light, green: (1 + (c.y - 1) * s.colors) * light, blue: (1 + (c.z - 1) * s.colors) * light,
		})
	}
	return stars
}

// How much smaller each generation of puffs is, and how many there are
const GENERATIONS = 3, SMALLER = .62
const makeNebulae = settings => {
	const s = Object.fromEntries(Object.entries(SKY_LIMITS.nebulae).map(([key, limits]) => [key, within(limits, settings[key])]))
	const A = fromHex(settings.colorA), B = fromHex(settings.colorB), puffs = [], dust = []
	for (let i = 0; i < floor(s.count); i++) {
		const rand = randomFrom(s.seed * 64 + i), cx = rand(), cy = rand(), size = rand(.7, 1.25) * s.size, way = rand(0, PI2), depth = rand(.1, .3), hue = rand()
		// (x, y) is from the nebula's middle, along is how far along it that is, -1 to 1
		const add = (x, y, r, along, generation, rand) => {
			const k = clamp(.5 + along * .55 + (hue - .5) * .5 + rand.normal() * .13, 0, 1), light = s.opacity * rand(.16, .3) * (1 - generation * .22)
			puffs.push({
				cx, cy, x: x * size, y: y * size, r: r * size, squash: rand(.55, 1), turn: rand(0, PI), depth, id: rand(),
				red: (A.x + (B.x - A.x) * k) * light, green: (A.y + (B.y - A.y) * k) * light, blue: (A.z + (B.z - A.z) * k) * light, alpha: 0,
			})
			if (generation + 1 >= GENERATIONS) return
			for (let j = 0; j < floor(s.detail); j++) {
				// Of its own, so more detail only adds puffs
				const own = randomFrom(floor(rand(0, 2 ** 31)) + j), at = own(0, PI2), away = r * own(.45, 1.05)
				add(x + cos(at) * away, y + sin(at) * away, r * SMALLER * own(.7, 1.25), along, generation + 1, own)
			}
		}
		// Its spine, a bent line of the biggest puffs
		const parts = 5, bend = rand(-.9, .9)
		let x = 0, y = 0
		const spine = Array.from({ length: parts }, (_, j) => {
			const at = way + bend * (j / (parts - 1) - .5) * 2
			x += cos(at) * .13 * s.spread; y += sin(at) * .13 * s.spread
			return { x: x + rand.normal() * .03, y: y + rand.normal() * .03 }
		})
		const mx = x / 2, my = y / 2
		spine.forEach((p, j) => add(p.x - mx, p.y - my, rand(.1, .17), j / (parts - 1) * 2 - 1, 0, randomFrom(floor(rand(0, 2 ** 31)))))
		const dusty = randomFrom(s.seed * 64 + i + 7919)
		for (let j = 0; j < 22; j++) {
			const p = spine[floor(dusty(0, parts))], from = dusty.normal() * .05, off = dusty.normal() * .05
			dust.push({
				cx, cy, x: (p.x - mx + from) * size, y: (p.y - my + off) * size, r: dusty(.025, .085) * size, squash: dusty(.3, .7), turn: way + dusty(-.5, .5),
				depth: depth * 1.15, id: dusty(), red: 0, green: 0, blue: 0, alpha: s.dust * dusty(.3, .9),
			})
		}
	}
	return { puffs, dust }
}

const color = vec4(), dot = vec2()
export class Sky {
	#stars = []
	#puffs = []
	#dust = []
	#color = fromHex(SKY_DEFAULTS.color)
	#stars_ = ""
	#nebulae_ = ""
	#settings = SKY_DEFAULTS
	/** Brings it in line with settings (like SKY_DEFAULTS), only making up again what's changed */
	set(settings) {
		this.#settings = settings
		this.#color = fromHex(settings.color)
		const stars = JSON.stringify(settings.stars), nebulae = JSON.stringify(settings.nebulae)
		if (stars !== this.#stars_) { this.#stars_ = stars; this.#stars = makeStars(settings.stars) }
		if (nebulae !== this.#nebulae_) {
			this.#nebulae_ = nebulae
			const { puffs, dust } = makeNebulae(settings.nebulae)
			this.#puffs = puffs; this.#dust = dust
		}
	}
	#drawPuffs(ctx, w, h, puffs, ox, oy) {
		const bg = this.#color
		for (const p of puffs) {
			const r = p.r * UNIT, c = cos(p.turn) * r, s = sin(p.turn) * r, k = p.squash
			// Dust hides what's behind it, in nearly the background's color
			color.x = p.red + bg.x * .6 * p.alpha; color.y = p.green + bg.y * .6 * p.alpha; color.z = p.blue + bg.z * .6 * p.alpha; color.w = p.alpha
			copies(w / 2 + (p.cx - .5) * NEBULA_TILE + (ox * p.depth + p.x) * UNIT, r, NEBULA_TILE, w, x => copies(h / 2 + (p.cy - .5) * NEBULA_TILE + (oy * p.depth + p.y) * UNIT, r, NEBULA_TILE, h,
				y => ctx.drawMat(2 * c, 2 * s, -2 * s * k, 2 * c * k, x - c + s * k, y - s - c * k, color, p.id)))
		}
	}
	/**
	 * Draws it over all of ctx, w by h CSS pixels, time seconds in, moved by (ox, oy), in UNITs:
	 * what's further away moves less
	 */
	draw(ctx, w, h, time, ox, oy) {
		const { x, y, z } = this.#color, { stars, nebulae, drift } = this.#settings
		ctx.clear(x, y, z, 1)
		ox += time * drift * .02
		const c = ctx.sub()
		c.blend = Blend.ADD
		if (nebulae.show) {
			c.shader = PUFF
			this.#drawPuffs(c, w, h, this.#puffs, ox, oy)
		}
		if (stars.show) {
			c.shader = DOT
			const twinkle = stars.twinkle
			// No smaller than a pixel, but fainter instead
			const least = .5 / c.pixelRatio()
			for (const s of this.#stars) {
				const r = max(s.r, least), fade = (s.r / r) ** 2 * (1 - twinkle * (.5 + .5 * sin(time * s.rate + s.phase))), ext = s.halo > .05 ? r * 5 : r + least * 2
				color.x = s.red * fade; color.y = s.green * fade; color.z = s.blue * fade; color.w = 0
				dot.x = r / ext; dot.y = s.halo > .05 ? s.halo : 0
				copies(w / 2 + (s.x - .5) * STAR_TILE + ox * s.depth * UNIT, ext, STAR_TILE, w, x => copies(h / 2 + (s.y - .5) * STAR_TILE + oy * s.depth * UNIT, ext, STAR_TILE, h,
					y => c.drawRect(x - ext, y - ext, 2 * ext, 2 * ext, color, dot)))
			}
		}
		if (nebulae.show && nebulae.dust > 0) {
			c.blend = Blend.DEFAULT
			c.shader = PUFF
			this.#drawPuffs(c, w, h, this.#dust, ox, oy)
		}
	}
}
