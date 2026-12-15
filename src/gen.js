/// <reference path="../types/gamma-global.d.ts" />

// Makes up how stars and worlds look (a look, see surface.js), from a category with modifiers (e.g
// "gas+>/"), a color and a seed. Only the seed changes anything at random, and the same one always gives
// the same look, so a color or modifier can change without the rest doing so

// Colors here are { x, y, z }, as looks have. Categories give their darkest shade, lowest, as
// lowestPower, the power of low it is, which generateLook() works it out from once low is settled
const rgb = (x, y, z) => ({ x, y, z })
const WHITE = rgb(1, 1, 1)
const mix = (a, b, k) => rgb(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k)
const scale = (c, k) => rgb(c.x * k, c.y * k, c.z * k)
const power = (c, k) => rgb(c.x ** k, c.y ** k, c.z ** k)
const gray = c => { const l = c.x * .3 + c.y * .59 + c.z * .11; return rgb(l, l, l) }
// A color with k of its white taken out, as bright as it was
const vivid = (c, k) => {
	const hi = max(c.x, c.y, c.z), lo = min(c.x, c.y, c.z) * k, s = hi / (hi - lo || 1)
	return rgb((c.x - lo) * s, (c.y - lo) * s, (c.z - lo) * s)
}

// Random numbers from a 32-bit seed (mulberry32), as rand(from, to)
const randomFrom = seed => (from = 0, to = 1) => {
	seed = seed + 0x6D2B79F5 | 0
	let n = imul(seed ^ seed >>> 15, 1 | seed)
	n = n + imul(n ^ n >>> 7, 61 | n) ^ n
	return from + (to - from) * ((n ^ n >>> 14) >>> 0) / 2 ** 32
}

// What worlds have in common, light coming from the same side for all
const world = rand => ({
	shadow: .5, lightAngle: .375, speed: .005, stretch: .8, noiseScale: .08, tilt: rand(-36, 36),
	lowestPower: 1.6, lowestAt: .2, highestAt: .22,
})
const star = (c, rand, { shade, glow, corona, level }) => {
	// White stars are darkened a little, or they'd have no room for lighter shades
	const base = scale(c, 1 - .13 * min(c.x, c.y, c.z) ** 4)
	return {
		low: power(base, .8 * shade), lowestPower: 1.4, high: power(base, .45 * shade), highest: power(base, .1 * shade),
		level: level + rand(-.04, .04), lowestAt: .2, highestAt: .2,
		haze: base, atmo: glow, corona: corona * rand(.8, 1.2), speed: .035, noiseScale: .1, stretch: rand(.4, .65), tilt: rand(-36, 36),
	}
}
// Its disk's outer edge flows ringFlow times as fast as it turns, and its inner edge faster
const blackHole = (c, rand, { width, lens, thick, heat }) => ({
	haze: mix(c, WHITE, .2), atmo: .0625, speed: .051, noiseScale: .125, tilt: rand(12, 30) * (rand() < .5 ? -1 : 1),
	ringFrom: 1.4, ringWidth: width, ringThick: thick, ringAlpha: 1, ringColor: vivid(c, .85),
	ringHeat: heat, ringDoppler: .57, ringFlow: 7, ringLens: lens, disk: true,
})

/** The categories, lightest to heaviest as they usually are: how each looks, for a color, with random numbers from rand(from, to) */
export const CATEGORIES = {
	// Gray, plain and airless, some with ice
	moon: (c, rand) => {
		const g = mix(gray(c), c, .25), ice = rand(), much = rand(.2, .55)
		return {
			...world(rand), low: scale(g, .55), lowestPower: 1.4, high: scale(g, .66), highest: scale(g, .8), level: rand(-.1, .1), lowestAt: .25, highestAt: .28,
			ice: ice < .5 ? much : 0, iceColor: mix(c, rgb(.85, .93, 1), .75), iceRough: rand(.2, .5), speed: .0007, noiseScale: rand(.07, .11), stretch: 1,
		}
	},
	// Frozen over, with cracks of the color: the thin line between low, where the noise is under 0, and
	// highest, where it's just over
	ice: (c, rand) => {
		const sheet = mix(rgb(.84, .92, 1), c, .12)
		return {
			...world(rand), low: scale(sheet, .9), lowestPower: 1.8, high: mix(scale(vivid(c, .8), .7), sheet, .15), highest: sheet, level: rand(-.05, .05), lowestAt: .25, highestAt: .0625,
			haze: sheet, atmo: .0625, speed: .002, noiseScale: rand(.11, .15), stretch: rand(.6, 1),
		}
	},
	rock: (c, rand) => {
		const own = vivid(c, .6), air = rand(), thick = rand(.06, .14), ice = rand(), much = rand(.15, .35)
		return {
			...world(rand), low: scale(own, .58), high: scale(own, .78), highest: scale(mix(own, WHITE, .25), .95), level: rand(-.12, .12), lowestAt: .16, highestAt: .2,
			desert: rand(), desertAt: rand(0, .5), ice: ice < .3 ? much : 0, iceRough: rand(.2, .5),
			haze: mix(own, WHITE, .2), atmo: air < .6 ? thick : 0, noiseScale: rand(.08, .12), stretch: rand(.6, 1),
		}
	},
	// Dry, in long dunes under a thin dusty sky
	dune: (c, rand) => {
		const sand = mix(vivid(c, .7), rgb(.9, .66, .38), .5)
		return {
			...world(rand), low: scale(sand, .84), lowestPower: 1.8, high: scale(mix(sand, WHITE, .12), .95), highest: mix(sand, WHITE, .4), level: rand(-.06, .1), lowestAt: .17, highestAt: .15,
			clouds: rand(.2, .35), cloudColor: mix(sand, WHITE, .5), cloudAlpha: .43, haze: mix(sand, WHITE, .2), atmo: .19, noiseScale: rand(.13, .18), stretch: rand(.25, .4),
		}
	},
	// Under thick clouds of the color, nearly all the way around
	tox: (c, rand) => {
		const own = vivid(c, .5)
		return {
			...world(rand), low: scale(own, .72), high: scale(own, .8), highest: scale(own, .88),
			clouds: rand(.8, .93), cloudColor: mix(own, WHITE, .35), cloudAlpha: .86, cloudScale: 1, haze: mix(own, WHITE, .15), atmo: .31, speed: .004, noiseScale: rand(.08, .11), stretch: rand(.2, .35),
		}
	},
	// Habitable: seas and continents. The redder than blue, the warmer, with less ice and more desert,
	// and the greener than red, the more grows there
	hab: (c, rand) => {
		const warm = c.x - c.z, green = clamp(.55 + 1.2 * (c.y - c.x), 0, 1), hot = max(warm, 0)
		const ground = mix(mix(rgb(.62, .42, .25), rgb(.24, .62, .26), green), rgb(.5, .56, .52), clamp(-warm - .5, 0, .6))
		return {
			...world(rand), low: mix(rgb(.12, .48, .85), rgb(.1, .6, .66), hot), high: ground,
			highest: mix(rgb(.9, .76, .45), rgb(.6, .78, .35), max(green - .8, 0) * 4),
			level: rand(-.12, .06), lowestAt: .18, highestAt: .12 + .18 * green - .08 * hot, desert: 1, ice: clamp(.25 - .35 * warm, 0, .7), iceRough: rand(.15, .3),
			clouds: rand(.3, .5), haze: mix(rgb(.35, .62, 1), rgb(1, .75, .5), hot * .6), atmo: .22, noiseScale: rand(.06, .085),
		}
	},
	// Nearly all sea, with an island or two
	ocean: (c, rand) => {
		const look = CATEGORIES.hab(c, rand)
		return { ...look, low: mix(look.low, vivid(c, .8), .12), level: rand(-.47, -.37), lowestAt: .5, desert: 0 }
	},
	// A dark crust over lava of the color
	lava: (c, rand) => {
		const hot = vivid(c, .95)
		return {
			...world(rand), low: mix(rgb(.16, .12, .12), hot, .06), high: hot, highest: mix(vivid(c, .6), rgb(1, .95, .6), .45),
			level: rand(-.16, -.04), lowestAt: .12, highestAt: .16, haze: hot, atmo: .19, noiseScale: rand(.08, .12), stretch: rand(.6, 1),
		}
	},
	// An ice giant: smooth, pale and bluish, with a few thin white clouds
	igas: (c, rand) => {
		const own = mix(vivid(c, .4), rgb(.45, .75, 1), .55)
		return {
			...world(rand), low: scale(own, .88), lowestPower: 1.4, high: scale(mix(own, WHITE, .08), .95), highest: mix(own, WHITE, .2), level: rand(-.1, .1), lowestAt: .28, highestAt: .28,
			clouds: rand(.2, .3), cloudAlpha: .57, haze: own, atmo: .19, speed: .004, noiseScale: rand(.07, .1), stretch: .125,
		}
	},
	lgas: (c, rand) => {
		const own = vivid(c, .25)
		return {
			...world(rand), low: scale(own, .84), lowestPower: 1.2, high: scale(mix(own, WHITE, .1), .92), highest: mix(own, WHITE, .35), lowestAt: .25, highestAt: .25,
			haze: own, atmo: .125, speed: .003, noiseScale: rand(.09, .13), stretch: .0625,
		}
	},
	gas: (c, rand) => {
		const own = vivid(c, .5)
		return {
			...world(rand), low: scale(own, .74), lowestPower: 1.8, high: scale(mix(own, WHITE, .15), .94), highest: mix(own, WHITE, .65), level: rand(-.08, .08), lowestAt: .18, highestAt: .2,
			haze: own, atmo: .125, speed: .006, noiseScale: rand(.13, .19), stretch: rand(.0625, .15),
		}
	},
	// Nearly a star, so it shines a little
	hgas: (c, rand) => {
		const own = vivid(c, .7)
		return {
			...world(rand), low: scale(own, .72), lowestPower: 2, high: scale(mix(own, WHITE, .12), .98), highest: mix(own, WHITE, .6), level: rand(-.05, .1), lowestAt: .16, highestAt: .2,
			haze: own, atmo: .6, corona: .016, shadow: .27, speed: .009, noiseScale: rand(.14, .2), stretch: rand(.1, .2),
		}
	},
	lstar: (c, rand) => star(c, rand, { shade: 1.6, glow: .6, corona: .032, level: -.02 }),
	// A white dwarf: small, calm and white
	wd: (c, rand) => ({
		...star(mix(c, WHITE, .6), rand, { shade: .6, glow: .8, corona: .02, level: .1 }),
		haze: mix(c, WHITE, .3), speed: .008, noiseScale: .07, stretch: 1,
	}),
	star: (c, rand) => star(c, rand, { shade: 1, glow: 1, corona: .06, level: .12 }),
	// Tiny and bright, its surface smeared around it by how fast it turns
	nstar: (c, rand) => ({
		...star(mix(c, WHITE, .35), rand, { shade: .6, glow: 1.9, corona: .05, level: .15 }),
		haze: vivid(c, .7), speed: .3, noiseScale: .14, stretch: .125, tilt: rand(20, 60) * (rand() < .5 ? -1 : 1),
	}),
	hstar: (c, rand) => star(c, rand, { shade: .7, glow: 1.6, corona: .1, level: .2 }),
	lbh: (c, rand) => blackHole(c, rand, { width: .6, lens: .15, thick: .02, heat: .43 }),
	bh: (c, rand) => blackHole(c, rand, { width: 1.3, lens: .43, thick: .03, heat: .86 }),
	hbh: (c, rand) => blackHole(c, rand, { width: 2.2, lens: .86, thick: .05, heat: 1 }),
}

// What each modifier does, twice as much (n = 2) if it's there twice, to a look of color c
const CLOUDS = { ".": () => WHITE, ",": c => scale(mix(WHITE, c, .4), .85), ":": c => scale(c, .36), ";": c => scale(c, .1) }
const contrast = (look, k) => {
	const { low, high, highest, lowestPower } = look
	if (!low) return
	// Lighter and darker than the shades' middle
	const middle = mix(low, high, .5), from = c => rgb(middle.x + (c.x - middle.x) * k, middle.y + (c.y - middle.y) * k, middle.z + (c.z - middle.z) * k)
	look.low = from(low); look.high = from(high); look.highest = from(highest)
	look.lowestPower = 1 + (lowestPower - 1) * k
}
// Turning k times as fast, and drifting so. A disk flows with it
const spin = (look, k) => {
	look.speed *= k
	look.drift *= k
}
// Stretched along the equator k times as long, within what stretch can hold (surface.js)
const stretch = (look, k) => { look.stretch = clamp((look.stretch ?? 1 / 16) / k, 1 / 16, 2) }
const MODIFIERS = {
	"+": (look, n) => contrast(look, 1.5 ** n),
	"-": (look, n) => contrast(look, .55 ** n),
	// About 3 and 10 times as fast, or as slow
	">": (look, n) => spin(look, 3.2 ** n),
	"<": (look, n) => spin(look, 3.2 ** -n),
	// 2 and 4 times as long, or as short, which squeezes what was only stretched a little
	"=": (look, n) => stretch(look, 2 ** n),
	"|": (look, n) => stretch(look, 2 ** -n),
	"&": (look, n) => { look.noiseScale *= 1.6 ** n },
	"^": (look, n) => { look.noiseScale /= 1.6 ** n },
	"/": (look, n, c, rand) => {
		const shift = rand(-.1, .1)
		if (look.disk) return
		const big = n > 1
		Object.assign(look, {
			ringFrom: (big ? 1.4 : 1.5) + shift, ringWidth: big ? 1 : .4, ringThick: big ? .03 : .02, ringAlpha: big ? .93 : .6,
			ringColor: scale(mix(c, rgb(.8, .72, .6), .5), .92), ringBands: big ? 1 : 0, ringCount: floor(rand(2, 10)),
		})
	},
	// A hot ring flowing round, as a black hole's disk does, but with no light bent round it
	"\\": (look, n, c, rand) => {
		const shift = rand(-.1, .1)
		if (look.disk) return
		const big = n > 1
		Object.assign(look, {
			ringFrom: (big ? 1.4 : 1.5) + shift, ringWidth: big ? 1.3 : .6, ringThick: big ? .03 : .02, ringAlpha: 1,
			ringColor: vivid(c, .85), ringHeat: big ? .86 : .43, ringDoppler: .57, ringFlow: 3,
		})
	},
}
for (const key in CLOUDS) MODIFIERS[key] = (look, n, c) => {
	if (look.disk) return
	look.clouds = max(look.clouds ?? 0, n > 1 ? .67 : .45)
	look.cloudColor = CLOUDS[key](c)
}

// After those, as it takes the clouds away
MODIFIERS["!"] = look => { look.clouds = 0 }

/** The modifiers, those that rule each other out together: a category should have only one of each group */
export const MODIFIER_GROUPS = ["+-", "<>", "=|", "&^", "/\\", ".,:;!"]

/**
 * How something looks: category is one of CATEGORIES, modifiers any of these, each doubled for more of it:
 * + more contrast, - less, > faster spin, < slower, = stretched along the equator, | less so or squeezed,
 * & more detail, ^ less, / rings, \ a hot ring flowing round, and for clouds, . white, , light, : dark and
 * ; almost black, or ! for none. color: { x, y, z }, seed: a 32-bit integer. Black holes have no use for
 * rings or clouds. Throws an Error if there's no such category
 */
export const generateLook = (category, modifiers, color, seed = 0) => {
	if (!Object.hasOwn(CATEGORIES, category)) throw new Error(`There's no category "${category}"`)
	const rand = randomFrom(seed), offsetX = rand(), offsetY = rand(), drift = rand(.001, .002), backwards = rand() < .15, ringSeed = rand(0, 2 ** 32)
	const look = {
		speed: 0, desertAt: .25, iceColor: rgb(.93, .93, 1), iceRough: .2, cloudColor: WHITE, cloudAlpha: 1, cloudScale: 1,
		offsetX, offsetY, drift, ...CATEGORIES[category](color, rand),
	}
	if (backwards) look.speed *= -1
	for (const key in MODIFIERS) {
		const n = modifiers.split(key).length - 1
		if (n) MODIFIERS[key](look, min(n, 2), color, randomFrom(ringSeed))
	}
	const { low, lowestPower } = look
	// More contrast can take low past what a color can be
	if (low) look.lowest = power(rgb(clamp(low.x, 0, 1), clamp(low.y, 0, 1), clamp(low.z, 0, 1)), lowestPower)
	delete look.lowestPower
	delete look.disk
	return look
}
