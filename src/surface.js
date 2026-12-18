/// <reference path="../types/gamma-global.d.ts" />

// A star seen close up: a ball of moving gas, in a few flat shades with clean edges, with a soft glow
// around it, or in its place, a world, with clouds, ice or a ring, or a black hole in its accretion disk.
// How one looks (a look: an object with FIELD_GROUPS' names), which gen.js makes up, is packed into 32
// bytes (packSurface()), which a few versions of one shader draw them all from

// Seeded random numbers in [0, 1) (mulberry32)
const seededRandom = seed => () => {
	seed = seed + 0x6d2b79f5 | 0
	let r = imul(seed ^ seed >>> 15, 1 | seed)
	r = r + imul(r ^ r >>> 7, 61 | r) ^ r
	return ((r ^ r >>> 14) >>> 0) / 4294967296
}

// The surface's noise, NOISE_SIZE pixels a side, repeating, made up once from NOISE_SEED: random values,
// blurred NOISE_BLUR pixels (a Gaussian's deviation), less NOISE_DIP of them blurred NOISE_WIDE, so blobs
// a few pixels across are ringed by a little of the opposite, with no finer detail, for bold shapes.
// Then shifted and scaled to NOISE_MEAN and a deviation (which the shader's thresholds are set for).
// There are two: a flat one, and a cube of it, which a ball's whole surface can be in without a seam. The
// cube's deviation is more, as smoothing it along one more axis takes more off it, so they look as strong.
// Both are smoothed (a cubic B-spline), so shapes cut out of them have no corners close up. The flat one's
// texture already is, NOISE_FINER times as fine, so the shader only takes one sample. A cube that fine would
// be too big, so the shader smooths it, from 4 samples. Both textures are from -1.5 to 1.5
export const NOISE_SIZE = 64
const NOISE_SEED = 1 // a power of 2
const NOISE_BLUR = 1, NOISE_WIDE = 2.5, NOISE_DIP = .7, NOISE_MEAN = .5, NOISE_DEVIATION = .137, NOISE_DEVIATION_3D = .145, NOISE_FINER = 16
// v blurred by a Gaussian of deviation s along each of its axes (of n values each, a power of 2), wrapping round
const blurNoise = (v, axes, s, n = NOISE_SIZE) => {
	const reach = ceil(s * 4), kernel = Float32Array.from({ length: reach * 2 + 1 }, (_, i) => exp(-((i - reach) ** 2) / (2 * s * s)))
	const total = kernel.reduce((a, b) => a + b)
	for (let axis = 0, step = 1; axis < axes; axis++, step *= n) {
		const out = new Float32Array(v.length)
		for (let i = 0; i < v.length; i++) {
			const at = floor(i / step) % n, from = i - at * step
			let sum = 0
			for (let k = -reach; k <= reach; k++) sum += kernel[k + reach] * v[from + (at + k & n - 1) * step]
			out[i] = sum / total
		}
		v = out
	}
	return v
}
const makeNoise = (axes, deviation) => {
	const next = seededRandom(NOISE_SEED), white = Float32Array.from({ length: NOISE_SIZE ** axes }, () => next())
	const blob = blurNoise(white, axes, NOISE_BLUR), wide = blurNoise(white, axes, NOISE_WIDE), v = blob.map((b, i) => b - NOISE_DIP * wide[i])
	const mean = v.reduce((a, b) => a + b) / v.length, was = sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length)
	return { size: NOISE_SIZE, data: Uint8Array.from(v, x => clamp(round(((x - mean) / was * deviation + NOISE_MEAN) * 255), 0, 255)) }
}
/** The noise, 0 to 255, by rows from the bottom, and how many to a row. For the cube, by layers of those */
export const NOISE = makeNoise(2, NOISE_DEVIATION), NOISE_3D = makeNoise(3, NOISE_DEVIATION_3D)
// v, NOISE_SIZE values across, made NOISE_FINER times as fine across by a cubic B-spline, wrapping round,
// and turned on its side, so doing it twice does both ways
const refineNoise = v => {
	const n = NOISE_SIZE, rows = v.length / n, fine = n * NOISE_FINER, out = new Float32Array(rows * fine)
	for (let x = 0; x < fine; x++) {
		const at = (x + .5) / NOISE_FINER - .5, i = floor(at), f = at - i, g = 1 - f
		const w0 = g * g * g / 6, w1 = (4 - 6 * f * f + 3 * f * f * f) / 6, w3 = f * f * f / 6, w2 = 1 - w0 - w1 - w3
		const x0 = (i - 1 + n) % n, x1 = (i + n) % n, x2 = (i + 1) % n, x3 = (i + 2) % n
		for (let y = 0, row = 0; y < rows; y++, row += n)
			out[x * rows + y] = w0 * v[row + x0] + w1 * v[row + x1] + w2 * v[row + x2] + w3 * v[row + x3]
	}
	return out
}
const toNoise = byte => (byte / 255 * 2 - 1) * 1.5
const noise = Texture(NOISE_SIZE * NOISE_FINER, NOISE_SIZE * NOISE_FINER, 1, SMOOTH | REPEAT, Formats.R16F_32F)
	.pasteData(refineNoise(refineNoise(Float32Array.from(NOISE.data, toNoise))))
// Each layer of the cube has the next three in its other channels, so one sample gets all 4 that smoothing
// across them needs
const noise3D = (() => {
	const { data } = NOISE_3D, layer = NOISE_SIZE ** 2, out = new Float32Array(data.length * 4)
	for (let i = 0; i < out.length; i++) out[i] = toNoise(data[((i >> 2) + (i & 3) * layer) % data.length])
	return Texture(NOISE_SIZE, NOISE_SIZE, NOISE_SIZE, SMOOTH | REPEAT, Formats.RGBA16F_32F).pasteData(out)
})()

// An image in place of the flat noise: how bright it is, IMAGE_SIZE pixels a side whatever its shape, with the
// noise's mean and deviation, so the same thresholds suit it. It's blurred by IMAGE_BLUR of its own pixels,
// or at least that many of these, as 256 shades and big pixels would show as steps along the shapes' edges.
// Unlike the noise, it can have fine detail, so it has mipmaps
export const IMAGE_SIZE = 1024
const IMAGE_BLUR = .7, IMAGE_MOST_BLUR = 16, IMAGE_MIPMAPS = 9, IMAGE_SHOWN = 2 // the mipmap for the editor
/**
 * An image of w by h pixels (anything a 2D canvas can draw), to use as a surface's noise: its darkest parts
 * are the noise's lowest, or with invert, its lightest are. { texture, size, data (a small one, as NOISE is), full (IMAGE_SIZE a side, the same way), fit }, fit being the fields that show
 * all of it across the ball's near side, or if it's twice as wide as tall or more, around the whole ball
 */
export const makeImageNoise = (image, w, h, invert = false) => {
	const n = IMAGE_SIZE, c = Object.assign(document.createElement("canvas"), { width: n, height: n }).getContext("2d", { willReadFrequently: true })
	// Either black or white on nothing still shows
	c.fillStyle = "#808080"
	c.fillRect(0, 0, n, n)
	c.imageSmoothingQuality = "high"
	// Upside down, as textures' rows are from the bottom
	c.setTransform(1, 0, 0, -1, 0, n)
	c.drawImage(image, 0, 0, n, n)
	const { data } = c.getImageData(0, 0, n, n), light = new Float32Array(n * n)
	for (let i = 0; i < light.length; i++) light[i] = (data[i * 4] * .2126 + data[i * 4 + 1] * .7152 + data[i * 4 + 2] * .0722) / 255
	if (invert) for (let i = 0; i < light.length; i++) light[i] = 1 - light[i]
	let v = blurNoise(light, 2, clamp(n / min(w, h), 1, IMAGE_MOST_BLUR / IMAGE_BLUR) * IMAGE_BLUR, n)
	const mean = v.reduce((a, b) => a + b) / v.length, was = sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length)
	// All one shade, it has no shapes to bring out
	const strength = was < .002 ? 0 : NOISE_DEVIATION * 3 / was
	v = v.map(x => clamp((x - mean) * strength, -1.5, 1.5))

	const texture = Texture(n, n, 1, SMOOTH | REPEAT | MIPMAP_SMOOTH, Formats.R16F_32F, IMAGE_MIPMAPS)
	let shown = null, full = null
	for (let mip = 0, size = n; mip < IMAGE_MIPMAPS; mip++, size /= 2) {
		texture.pasteData(v, 0, 0, 0, size, size, 1, mip)
		const bytes = () => Uint8Array.from(v, x => round((x / 3 + .5) * 255))
		if (mip === 0) full = bytes()
		if (mip === IMAGE_SHOWN) shown = { size, data: bytes() }
		const half = size / 2, next = new Float32Array(half * half)
		for (let i = 0; i < next.length; i++) {
			const at = (floor(i / half) * size + i % half) * 2
			next[i] = (v[at] + v[at + 1] + v[at + size] + v[at + size + 1]) / 4
		}
		v = next
	}
	// The near side is 4 periods of noiseScale 1 across (bulge()), and the whole way round is 8
	return { texture, ...shown, full, fit: { noiseScale: .25, stretch: clamp(h / w, .5, 2), offsetX: .5, offsetY: .5 } }
}

// Speeds are whole numbers of 1 / TIME_PERIOD noise periods a second, so everything's back where it
// started after TIME_PERIOD seconds, and the time can wrap there
export const TIME_PERIOD = 4096
// With 3D noise, it's the ball that turns: this many times for each noise period of speed, a whole number,
// so that's back where it started too
const TURNS = 4

const rgb = (x, y, z) => ({ x, y, z }), BLACK = rgb(0, 0, 0)

// Smoothing widens the edges between the ball's shades, its ice, its clouds and its corona's flares by
// SMOOTH_MOST, in the noise's units, times its square, so its first steps soften the edges, and at 1
// nothing of its flat shades is left
const SMOOTH_MOST = .8
// With sharpLine, the line between low and high is widened only SHARP_LINE as far as the rest
const SHARP_LINE = .1
// How far the edges are widened, in the noise's units, for a look
const softness = look => {
	const f = FIELDS.get("smoothing"), v = f.unpack(packValue(f, look.smoothing ?? 0))
	return v * v * SMOOTH_MOST
}
// How far a corona reaches from the ball's edge, in radii: its flares, and half how far their edges are widened
const coronaReach = look => (look.corona ?? 0) * (6 + 1.5 * softness(look))

// A hot ring or disk shines: it's HOT_BOOST hotter all over (whiter, see RING), its coolest shade is
// HOT_LIGHT of the way to its warm one, and round it is a halo, from HALO_MIN as bright as its warm shade
// (for ringHeat 0) to fully (1), and less the less opaque it is, which fades by a factor of e every
// HALO_BASE + HALO_PER_WIDTH times its width radii, drawn out to HALO_REACH times that. Below a ringHeat of
// HOT_FULL, all three fade (fullHeat), towards HOT_COOL cooler than no boost, none of the way, and HALO_COOL
// as bright
const HOT_BOOST = .2, HOT_LIGHT = .5, HALO_MIN = .5, HALO_BASE = .1, HALO_PER_WIDTH = .15, HALO_REACH = 5
const HOT_FULL = 3 / 7, HOT_COOL = .2, HALO_COOL = .5
const haloWidth = ringWidth => HALO_BASE + HALO_PER_WIDTH * ringWidth

// A packed field: bits is how many it takes (a channel, for colors), a negative number being signed,
// pack() the number packed for a value (before rounding), unpack() the value for that number, and glsl
// the same in GLSL, from x, the number as a float, or null for one that isn't packed. For the editor, lo and hi are the
// least and most that number can be. key is its short name (packLook())
const field = (key, name, bits, pack, unpack, glsl, isColor = false) => {
	const n = abs(bits), lo = bits < 0 ? -(2 ** (n - 1)) : 0
	return { key, name, bits: n, signed: bits < 0, pack, unpack, glsl, isColor, lo, hi: lo + 2 ** n - 1 }
}
const part = (key, name, bits, isColor = false) => {
	const most = 2 ** bits - 1
	return field(key, name, bits, v => v * most, x => x / most, `x / ${most}.`, isColor)
}
const color = (key, name, bits) => part(key, name, bits, true)
const step = (key, name, bits, per) => field(key, name, bits, v => v * per, x => x / per, `x / ${per.toFixed(1)}`)
// 2 to the power of t, cheaply: exact at whole numbers, and straight between them. In GLSL (glslExp2(), of
// x / per) that's adding t, in fixed point, to the bits of the float 1, as its exponent and mantissa. And its
// inverse, which in GLSL (glslLog2()) is those bits less the float 1's, in fixed point
const cheapExp2 = t => { const e = floor(t); return 2 ** e * (1 + t - e) }
const cheapLog2 = y => { if (!(y > 0)) return -Infinity; const e = floor(log2(y)); return e + y / 2 ** e - 1 }
const glslFloat = n => Number.isInteger(n) ? `${n}.` : `${n}`
const glslExp2 = (x, per) => `intBitsToFloat(${0x3f800000} + int(${x} * ${glslFloat(2 ** 23 / per)}))`
const glslLog2 = y => `(float(floatBitsToInt(${y}) - ${0x3f800000}) / ${glslFloat(2 ** 23)})`
// A field of scale times cheapExp2((x + shift) / per), per steps an octave
const power = (key, name, bits, per, scale, shift = 0) => field(key, name, bits,
	v => cheapLog2(v / scale) * per - shift, x => scale * cheapExp2((x + shift) / per),
	`${glslFloat(scale)} * ${glslExp2(shift ? `(x + ${glslFloat(shift)})` : "x", per)}`)
// A field from `from` up, by scale times (cheapExp2(x / per) - 1)
const octaves = (key, name, bits, per, scale, from = 0) => field(key, name, bits,
	v => cheapLog2(max((v - from) / scale + 1, 1)) * per, x => from + (cheapExp2(x / per) - 1) * scale,
	`${glslFloat(from)} + (${glslExp2("x", per)} - 1.) * ${glslFloat(scale)}`)
// How many times ringCount bands the widest ring has, the narrowest having ringCount (FIELD_GROUPS.Ring)
const RING_COUNT_MOST = 4
// ringWidth's steps an octave, and its scale (octaves())
const RING_WIDTH_PER = 8, RING_WIDTH_SCALE = .1
// A field only hot rings have (hot true), or only the others (false): see LAYOUT
const ifHot = (hot, f) => ({ ...f, hot })
/** The fields, by what they're for */
export const FIELD_GROUPS = {
	// Its shades, from darkest to lightest: lowest, low, high and highest. The noise, n, turns from low to
	// high at 0, to lowest below -lowestAt, and to highest above highestAt. level is added to it
	Shades: [
		color("lo", "low", 6), color("lw", "lowest", 6), color("hi", "high", 6), color("hx", "highest", 6),
		step("lv", "level", -5, 32), step("la", "lowestAt", 5, 32), step("ha", "highestAt", 5, 32),
	],
	// Its noise: how many periods a radius at its middle, how much it's stretched along the equator
	// (less than 1 being longer, more being squeezed), and which part of it shows. How fast that moves,
	// and how fast clouds drift over it and the ice's edge shifts (drift). And how far its axis is tilted, in
	// degrees: it's always in the screen's plane. That's not packed, but turned into the turn the shader's
	// given (drawStarSurface())
	Noise: [
		power("ns", "noiseScale", 5, 6, 1 / 32), power("st", "stretch", 4, 3, 1, -12),
		step("ox", "offsetX", 5, 32), step("oy", "offsetY", 5, 32), step("sp", "speed", -12, TIME_PERIOD), step("dr", "drift", -5, TIME_PERIOD),
		field("ti", "tilt", -5, v => v / 6, x => x * 6, null),
	],
	// Its ground. How much more desert (highest) there is either side of the equator than elsewhere, or
	// if negative, on the equator. How far ice covers it from the poles, 0 being none, its color, and how
	// uneven its edge is. How dark its shadow is, on the side away from the light, which is in front of
	// it, towards lightAngle (in turns)
	World: [
		field("de", "desert", -4, v => v * 7, x => x / 7, "x / 7."), part("ic", "ice", 4), color("icc", "iceColor", 5), step("icr", "iceRough", 3, 10),
		part("sh", "shadow", 4), step("an", "lightAngle", 4, 16),
	],
	// What's over it. Its atmosphere: its color (or black for lowest), and how far it reaches, in radii
	// from the edge, as does its corona, a flat flickering edge of gas. And how far clouds cover it, 0
	// being none, their color, how opaque they are, and how many times as fine as the noise
	Sky: [
		color("hz", "haze", 5), step("at", "atmo", 5, 16), step("co", "corona", 5, 64),
		part("cl", "clouds", 4), color("clc", "cloudColor", 5), part("cla", "cloudAlpha", 3),
		field("cls", "cloudScale", 3, v => v * 2 - 1, x => (x + 1) / 2, "(x + 1.) / 2."),
	],
	// Its ring, or disk, around the equator, so it's seen from its edge: how far from the middle it
	// starts (up to 8) and how much further it ends (up to about 23), in radii, in finer steps the nearer
	// and narrower, half how thick it is, how opaque (0 for none), its color, how marked its bands are (how
	// clear the gaps between them, and how much darker some are), and how many it has, 2 if left out, for
	// the narrowest, and more the wider, up to RING_COUNT_MOST times as many for the widest, by how many
	// octaves wide it is (rounded down). Hot ones have no bands
	Ring: [
		octaves("rf", "ringFrom", 5, 8, .5, 1), octaves("rw", "ringWidth", 6, RING_WIDTH_PER, RING_WIDTH_SCALE), step("rt", "ringThick", 3, 100),
		part("ra", "ringAlpha", 4), color("rc", "ringColor", 5), ifHot(false, part("rb", "ringBands", 3)),
		ifHot(false, field("rn", "ringCount", 4, v => v - 2, x => x + 2, "x + 2.")),
	],
	// For black holes' disks, how hot it glows (0 for a plain ring), how much hotter the side coming
	// towards the viewer looks, how fast it flows at its outer edge (3 times that at its inner one), as a
	// whole multiple of how fast the star turns (speed), the same way round, or the
	// other way if negative, and how far light from behind is bent around the hole. And how smoothly its
	// shades turn from one to the next, 0 being flat shades with clean edges, and 1 none at all, but with
	// sharpLine 1, the line between low and high stays much sharper than the rest, lowest and highest each
	// keeping to their side of it
	Special: [
		part("dh", "ringHeat", 3), ifHot(true, part("dd", "ringDoppler", 3)), ifHot(true, step("df", "ringFlow", -4, 1)), part("dl", "ringLens", 3),
		part("sm", "smoothing", 2), part("sl", "sharpLine", 1),
	],
}
/** Every field, by name */
export const FIELDS = new Map(Object.values(FIELD_GROUPS).flat().map(f => [f.name, f]))
const KEYS = new Map(Array.from(FIELDS.values(), f => [f.key, f]))
// The fields in each of the 8 words, lowest bits first, filling them all. Two with a | between share the
// same bits, the first being there if the ring's not hot (ringHeat is 0), and the second if it is
const LAYOUT = [
	"low speed smoothing",
	"lowest lowestAt highestAt stretch",
	"high noiseScale offsetX ice",
	"highest offsetY shadow level",
	"iceColor atmo corona lightAngle iceRough",
	"cloudColor drift desert clouds cloudAlpha sharpLine",
	"ringColor ringFrom ringWidth ringThick ringLens",
	"haze ringAlpha ringCount|ringFlow ringBands|ringDoppler ringHeat cloudScale",
]
// { word, at (its lowest bit) } for each field
const PLACES = new Map()
LAYOUT.forEach((names, word) => {
	let at = 0
	for (const shared of names.split(" ")) {
		let size = 0
		for (const name of shared.split("|")) {
			const { bits, isColor } = FIELDS.get(name)
			PLACES.set(name, { word, at })
			size = max(size, bits * (isColor ? 3 : 1))
		}
		at += size
	}
	if (at > 32) throw new Error(`Word ${word} of a packed surface has ${at} bits`)
})
for (const [name, f] of FIELDS) if ((f.glsl === null) === PLACES.has(name)) throw new Error(`${name} is ${f.glsl === null ? "" : "not "}packed`)

/** The number packed for a value of a field (or of a channel, for colors) */
export const packValue = (f, v) => clamp(round(f.pack(v)), f.lo, f.hi)
// Whether a field of a look is anything once packed
const has = (look, name) => {
	const v = look[name], f = FIELDS.get(name)
	return !!v && (f.isColor ? packValue(f, v.x) + packValue(f, v.y) + packValue(f, v.z) : packValue(f, v)) > 0
}
/** Whether a field does anything for a look, rather than being one of only hot rings, or only others */
export const fieldApplies = (f, look) => f.hot === undefined || f.hot === has(look, "ringHeat")
/**
 * Packs how a surface looks, an object with the fields' names (0 for any left out), into two vectors of
 * 4 32-bit integers, { a, b }, rounding each to what its bits can hold
 */
const packSurface = look => {
	const words = new Uint32Array(8)
	for (const [name, f] of FIELDS) {
		const v = look[name], place = PLACES.get(name), n = f.bits
		if (v === undefined || !place || !fieldApplies(f, look)) continue
		const { word, at } = place, put = (v, at) => { words[word] |= (packValue(f, v) & 2 ** n - 1) << at }
		if (f.isColor) { put(v.x, at); put(v.y, at + n); put(v.z, at + 2 * n) }
		else put(v, at)
	}
	const { 0: x, 1: y, 2: z, 3: w, 4: X, 5: Y, 6: Z, 7: W } = words
	return { a: { x, y, z, w }, b: { x: X, y: Y, z: Z, w: W } }
}

/**
 * A look as short as it can be written: { key: integer }, by its fields' short names, each the number
 * packed for it, from 0 (a signed field's least being 0). A color's is red's, green's and blue's bits,
 * highest first. They depend on how many bits each field has, so changing that changes what they mean
 */
export const packLook = look => Object.fromEntries(Array.from(KEYS, ([key, f]) => {
	const v = look[f.name] ?? (f.isColor ? BLACK : 0), n = f.bits
	return [key, f.isColor ? packValue(f, v.x) << 2 * n | packValue(f, v.y) << n | packValue(f, v.z) : packValue(f, v) - f.lo]
}))
/** The look, or part of one, packed by packLook(). Throws an Error saying what's wrong if it isn't one */
export const unpackLook = packed => {
	if (!packed || typeof packed !== "object" || Array.isArray(packed)) throw new Error("Not a { ... } of fields")
	const look = {}
	for (const [key, v] of Object.entries(packed)) {
		const f = KEYS.get(key)
		if (!f) throw new Error(`No field ${key.slice(0, 16)}`)
		const n = f.bits, end = 2 ** (f.isColor ? 3 * n : n), most = 2 ** n - 1
		if (!Number.isInteger(v) || v < 0 || v >= end) throw new Error(`${key} isn't 0 to ${end - 1}`)
		look[f.name] = f.isColor ? rgb(f.unpack(v >> 2 * n), f.unpack(v >> n & most), f.unpack(v & most)) : f.unpack(v + f.lo)
	}
	return look
}

// GLSL unpacking a field into a variable of its name
// GLSL for the number packed for a field (or a color's channel, at bit at), unsigned
const bitsOf = (name, at = PLACES.get(name).at) => {
	const { word } = PLACES.get(name)
	return `(param${word >> 2}.${"xyzw"[word & 3]} >> ${at}u & ${2 ** FIELDS.get(name).bits - 1}u)`
}
// name's value from the words it's packed in
const unpackPacked = name => {
	const { bits: n, signed, glsl, isColor } = FIELDS.get(name), { word, at } = PLACES.get(name)
	const from = `param${word >> 2}.${"xyzw"[word & 3]}`
	const get = at => glsl.replace(/\bx\b/g, signed ? `float(int(${from} << ${32 - at - n}u) >> ${32 - n})` : `float${bitsOf(name, at)}`)
	return isColor ? `vec3 ${name} = vec3(${get(at)}, ${get(at + n)}, ${get(at + 2 * n)});` : `float ${name} = ${get(at)};`
}
/** The name of the #define with a field's value, in place of its packed words (surfaceGLSL()) */
export const fieldMacro = name => name.replace(/[A-Z]/g, "_$&").toUpperCase()
// name's value from its #define
const unpackDefined = name => `${FIELDS.get(name).isColor ? "vec3" : "float"} ${name} = ${fieldMacro(name)};`
// GLSL for how many octaves wide the ring is, the number packed for ringWidth (see octaves()): from its
// bits, or worked out again from its #define
const ringOctavesPacked = () => `float${bitsOf("ringWidth")}`
const ringOctavesDefined = () => `clamp(round(${glslLog2(`(${fieldMacro("ringWidth")} / ${glslFloat(RING_WIDTH_SCALE)} + 1.)`)} * ${glslFloat(RING_WIDTH_PER)}), 0., ${glslFloat(FIELDS.get("ringWidth").hi)})`

// Distances are in radii from its middle. param0, param1: how it looks, packed, param2: (how
// opaque its atmosphere is, how opaque all of it is, the cosine and sine of its tilt), param3: the time,
// wrapped, in TIME_PERIODs, param4: the quad, as (its bottom left corner, its size), param5 to param7: the
// columns of the turn from the view to the star's own space (where it's seen straight on), then by
// its tilt, so it's across the equator (x) and up the axis (y).
// It can cover the whole screen, so each pixel only works out what can show there, in branches: the ball's
// inside its edge, what's round it outside, and the ring's
// where the ray meets it. The noise has no mipmaps, and is sampled at level 0, which can be done in
// branches, but derivatives can't be taken in them, so each thing is measured in one, then its derivative
// taken outside, then it's drawn in another. As derivatives are of 2x2 pixels, branches reach a few
// pixels past where they show (MARGIN, in pixels), so a pixel's neighbors have measured it too.
// Code that never runs still slows the rest down, by the registers it needs, so there's a shader for each
// of SHADERS: BALL is defined in those for what has anything on its ball or a corona (black holes don't),
// RING in those for what has a ring or disk, and NOISE_3D in those whose ball is in the cube of noise, or
// IMAGE in those whose ball and corona are of an image (their clouds and ring are still of the flat noise).
// noiseKind is "cube", "image" or "flat"
const surfaceSource = (ball, ring, noiseKind, defined = false) => {
	const unpack = defined ? unpackDefined : unpackPacked, ringOctaves = defined ? ringOctavesDefined : ringOctavesPacked
	const unpackAll = (...names) => names.map(unpack).join("\n\t")
	return `
${ball ? "#define BALL" : ""}
${ring ? "#define RING" : ""}
${noiseKind === "cube" ? "#define NOISE_3D" : noiseKind === "image" ? "#define IMAGE" : ""}
const float TAU = 6.2831853, MARGIN = 3.;
float noise(vec2 uv){ return textureLod(uni0, vec3(uv, 0), 0.).r; }
#ifdef IMAGE
// The ball's pattern, sharp being the mipmap to take it from
float pattern(vec2 uv, float sharp){ return textureLod(uni1, vec3(uv, 0), sharp).r; }
#else
#define pattern(uv, sharp) noise(uv)
#endif
#ifdef NOISE_3D
// The same, in the cube (uni1), smoothed here, across its layers by the 4 in each sample's channels
float noise3D(vec3 at){
	at = at * ${NOISE_SIZE}. - .5;
	vec3 f = fract(at), i = at - f, g = 1. - f;
	vec3 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., a = w0 + w1, b = 1. - a;
	vec2 lo = (i.xy - .5 + w1.xy / a.xy) / ${NOISE_SIZE}., hi = (i.xy + 1.5 + w3.xy / b.xy) / ${NOISE_SIZE}.;
	float layer = mod(i.z - 1., ${NOISE_SIZE}.);
	vec4 x0 = textureLod(uni1, vec3(lo, layer), 0.) * a.x + textureLod(uni1, vec3(hi.x, lo.y, layer), 0.) * b.x;
	vec4 x1 = textureLod(uni1, vec3(lo.x, hi.y, layer), 0.) * a.x + textureLod(uni1, vec3(hi, layer), 0.) * b.x;
	return dot(x0 * a.y + x1 * b.y, vec4(w0.z, w1.z, b.z - w3.z, w3.z));
}
// v turned around the axis by a part of a turn, its near side going the way the flat noise moves
vec3 spun(vec3 v, float turn){
	float c = cos(turn * TAU), s = sin(turn * TAU);
	return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
}
#endif
// 0 to 1 as v goes past 0, over a pixel, which v changes by w over
float edge(float v, float w){ return clamp(v / max(w, 1e-5) + .5, 0., 1.); }
// Where the noise is for v, a point on the ball as seen straight on (in radii from its middle): bulging
// towards the viewer, and past the edge, going on straight out
vec2 bulge(vec2 v){
	float l = length(v);
	return v / ((sqrt(max(1. - l, 0.)) + .5) * max(l, 1.));
}

#ifdef RING
// How much darker a ring's band i is, 0 to 1, unevenly: the innermost not at all, the next nearly fully
float bandShade(float i){ return .5 - .5 * cos(i * 2.5); }
// How far a ring's gap i is off its even place, in bands, and half how wide it is, unevenly, seed
// (a star's own) making each ring's its own. Together under half a band, so the nearest even place is
// always the nearest gap's
vec2 bandGap(float i, float seed){ return vec2(.28 * sin(i * 2.9 + seed) * cos(i * 1.3 + 2. * seed), .1 + .06 * cos(i * 4.1 + seed)); }

// The ring or disk, where a line meets it, in three steps (macros, as they're taken for each crossing in
// turn, since some phones' drivers get loops over arrays and inout parameters wrong), as the derivatives of what each finds are taken between them.
// RING_MEET finds where the line through O, along K, meets it, in the star's
// space across the equator (x), up its axis (y) and in depth (z). It's a flat annulus from
// ringFrom to ringTo around the equator, slab thick either side of its plane (thinning towards its outer
// edge), which the star's own view sees from its edge, so it's a line right across.
// Over the part of the line inside the slab, from ta to tb, it's there if the line gets within its outer
// edge and past its inner one. HIT is where the line comes nearest its axis there, and AT how far from
// the axis that is, how far the line gets from it, and how far inside the slab it is (less than 0 outside).
// The ball's surface is AHEAD further along the line than where it crosses the ring's plane (less than 0
// if it's before it): FRONT is whether the line's inside the slab before that, as seen nearly edge on, it
// is for a long way either side of the plane. With CUT, only the part before the surface counts, the rest
// being hidden by the ball
#define RING_MEET(O, K, AHEAD, CUT, HIT, AT, FRONT) { \\
	vec3 o = (O), k = (K); \\
	float slab = ringThick * sqrt(clamp((ringTo - abs(o.x)) / ringWidth, 0., 1.)); \\
	float slope = abs(k.y) < 1e-5 ? 1e-5 : k.y, mid = -o.y / slope, reach = (slab + px * .5) / abs(slope), ta = mid - reach, tb = mid + reach; \\
	FRONT = (AHEAD) >= -reach; \\
	if(FRONT && (CUT)) tb = min(tb, mid + (AHEAD)); \\
	float tn = clamp(-dot(o.xz, k.xz) / max(dot(k.xz, k.xz), 1e-9), ta, tb); \\
	HIT = o.xz + k.xz * tn; \\
	AT = vec3(length(HIT), max(length(o.xz + k.xz * ta), length(o.xz + k.xz * tb)), slab + 2. * ringTo * abs(slope) - abs(o.y)); \\
}
// Whether any of it can show there, W being how much AT changes over a pixel
#define RING_SHOWS(AT, W) (AT.x - ringTo - .06 * isHot * ringWidth < MARGIN * W.x && ringFrom - AT.y < MARGIN * W.y && AT.z > -MARGIN * max(W.z, px))
// How hot it is there, and where its outer edge is, into HEAT. A hot disk's outer edge is uneven,
// its clumps flowing round with it, by the angle around it there, a whole number of times round the
// noise, so it has no seam. It's hotter (whiter, in flat shades) all over the hotter it is (ringHeat),
// further in, in clumps going round with it the same way (so its near and far halves go by opposite ways,
// and so does its light bent round the hole), and on the side coming towards the viewer. The clumps at its
// inner edge (inside) go round 3 times as fast as those at its outer one (outside), fading from one to
// the other between
#define RING_HEAT_AT(HIT, AT, HEAT) { \\
	float at = clamp((AT.x - ringFrom) / ringWidth, 0., 1.), turnAt = atan(HIT.y, HIT.x) / TAU; \\
	float outside = noise(vec2(turnAt * 2. + flow, .8)), inside = noise(vec2(turnAt * 2. + flow * 3., AT.x * .07 + .25)); \\
	HEAT = vec2(${.1 + HOT_BOOST} + .9 * ringHeat - ${HOT_BOOST + HOT_COOL} * (1. - fullHeat) - at * 1.3 + .35 * mix(inside, outside, at) \\
		+ .35 * ringDoppler * sign(speed * ringFlow) * clamp(HIT.x / ringFrom, -1., 1.), ringTo + ringWidth * .04 * outside); \\
}
// What it looks like there, premultiplied, into OUT, hw being how much its heat changes over a pixel. Its
// bands are by the radius at HIT: ringCount of them, unevenly wide, with gaps between (gapAt being the
// nearest's number, past how far past it), each shifted and widened its own way (bandGap()), a fifth as
// wide on average, but none in a hot one. Where they're
// too thin to see (bw being how many a pixel covers), they fade to what they'd average. Its halo is drawn
// apart from it, in main().
// Its edges are smoothed over a pixel, but at most aa, as where the ray jumps from one part of the disk
// to another between pixels, the radius does too, and smoothing over that would draw a faint line
#define RING_SHADE(AT, W, HEAT, HW, OUT) { \\
	float at = clamp((AT.x - ringFrom) / ringWidth, 0., 1.), aa = max(px * 4., .02); \\
	float line = edge(HEAT.y - AT.x, min(W.x, aa)) * edge(AT.y - ringFrom, min(W.y, aa)) * edge(AT.z, px); \\
	float bands = at * ringCount, gapAt = clamp(floor(bands + .5), 1., ringCount - 1.), bw = W.x * ringCount / ringWidth, clear = clamp(1.5 - bw, 0., 1.); \\
	vec2 gap = bandGap(gapAt, offsetX * TAU); \\
	float past = bands - gapAt - gap.x; \\
	float dark = mix(.5, mix(bandShade(gapAt - 1.), bandShade(gapAt), edge(past, bw)), clear); \\
	line *= 1. - ringBands * mix(.2, edge(gap.y - abs(past), bw), clear); \\
	vec3 shade = mix(mix(mix(ringColor, warm, ${HOT_LIGHT} * fullHeat) * (1. - .35 * ringBands * dark), warm, edge(HEAT.x - .45, HW)), vec3(1), edge(HEAT.x - .85, HW)); \\
	OUT = vec4(shade, 1) * ringAlpha * line; \\
}

// How far a hot ring looks from the ray through O along DIR, into AWAY, in radii across the ray: all of it
// (WHOLE true), or its near half, towards where DIR comes from. As the ray sees it, flattened: x along the
// ring's plane and y up from it, the near half being y > 0, squashed by s, so nothing jumps as the ray goes
// parallel to the plane (s = 0), where the ring's a line. In or out from the ring, its edge is an ellipse,
// a wide and a * s high. The way n from its nearest point is along (x m, y (1 - s² + m)), for an m (s² on the
// ellipse) that's a root of m² (m - past) = cube³, past being x / a - 1 + s². cube depends on m too, but only
// a little, so it's found from a guess, w, for 1 - s² + m (exact on the ellipse and along its axes). The root
// is cube * h, h being guessed from z, past / cube, then closer by a step of Newton's method. Then it's as far
// as the ellipse's tangent facing n is, which being a little off hardly changes. What matters is that it's all
// smooth: a max() of simpler guesses, or a jump in slope, shows as an edge in the halo, though it's hardly
// off. So past the near half's ends (below, from it), it's measured from a little way back over them, as
// right on the line between them, n turns suddenly. A macro, as it's taken for each ray
#define HALO(O, DIR, WHOLE, AWAY) { \\
	vec3 through = (O), dir = (DIR); \\
	float across = length(dir.xz) + 1e-6, full = length(vec2(across, dir.y)), s = max(abs(dir.y) / full, .005), s2 = s * s; \\
	vec2 e = dir.xz / across; \\
	float up = (across * through.y - dir.y * dot(through.xz, e)) / full, side = WHOLE ? abs(up) : dir.y < 0. ? -up : up, below = max(-side, 0.); \\
	vec2 at = vec2(abs(through.z * e.x - through.x * e.y), max(max(side, .25 * below), 1e-4)), tall = vec2(at.x, at.y / s2); \\
	float r = length(vec2(at.x, at.y / s)), a = clamp(r, ringFrom, ringTo); \\
	float w = 1. + (r / a - 1.) * r * r / dot(tall, tall), wy = s * w * at.y / a; \\
	float cube = pow(max(wy * wy / (w + at.x / a), 1e-20), 1. / 3.), z = (at.x / a - 1. + s2) / cube; \\
	float h = z > 0. ? (z + 2. * sqrt(z * z + 2.25)) / 3. : inversesqrt(1. / (1. - z / 3.) - z); \\
	h -= (h * h * (h - z) - 1.) / (h * (3. * h - 2. * z)); \\
	vec2 n = normalize(vec2(at.x * cube * h, at.y * (1. - s2 + cube * h))); \\
	float off = dot(at, n) - a * length(vec2(n.x, n.y * s)); \\
	AWAY = length(vec2(off * n.x, 1.25 * below - off * n.y)); \\
}
#endif

void main(){
	${unpackAll("low", "lowest", "level", "high", "highest", "haze", "atmo", "corona", "speed",
		"noiseScale", "stretch", "offsetX", "offsetY", "ice", "clouds", "shadow", "lightAngle", "ringAlpha")}

	vec2 p = param4.xy + pos * param4.zw;
	float d = length(p), px = fwidth(d), disc = edge(1. - d, px);
	// The point of the ball under p (or past its edge, of the plane through its middle facing the view),
	// turned from the view to the star's own space, tilted: q, where it is on the ball as if seen that way.
	// The eye is towards -z, as in Gamma's perspective
	float ct = param2.z, st = param2.w;
	mat3 toStar = mat3(param5, param6, param7);
	vec3 seen = toStar * vec3(p, -sqrt(max(1. - d * d, 0.)));
	vec2 q = seen.xy;

	// Which of it can show here: the ball, or what's round it, or near its edge, both
	bool inside = d < 1. + MARGIN * px, outside = d > 1. - MARGIN * px;
	vec2 scale = vec2(stretch, 1) * noiseScale, moved = vec2(offsetX + fract(param3 * speed * ${TIME_PERIOD}.), offsetY);
#ifdef NOISE_3D
	// The ball is a shell in the cube, around the offset, its far side being as much a part of it as its
	// near one. Stretched along the equator is across the axis, both ways
	float turn = fract(param3 * speed * ${TIME_PERIOD * TURNS}.);
	vec3 scale3 = scale.xyx, offset3 = vec3(offsetX, offsetY, 0);
#endif
#ifdef IMAGE
	// How many of its pixels are in one of the screen's, at the ball's middle, which bulge() moves uv by 1 / 1.5 over
	vec2 pw = fwidth(p);
	float sharp = log2(max(max(pw.x, pw.y) / 1.5 * noiseScale * max(stretch, 1.) * ${IMAGE_SIZE}., 1.));
#endif

#ifdef BALL
	// How far the edges cut from the noise are widened, in its units
	${unpackAll("smoothing")}
	float soft = smoothing * smoothing * ${SMOOTH_MOST};
	// The ball's noise, and how far past the edges of its desert, its ice and its clouds this is
	vec4 ground = vec4(0, 0, 0, -1);
	if(inside){
		${unpackAll("highestAt", "desert", "iceRough", "drift")}
		// Whole numbers of times the movement and the drift, so they don't jump as those wrap around
		drift = fract(param3 * drift * ${TIME_PERIOD}.);
#ifdef NOISE_3D
		vec3 on = seen / max(d, 1.);
		float n = noise3D(spun(on, turn) * scale3 + offset3) + level;
#else
		// The noise (bulge()), turned so the ball's far side shows (seen.z > 0), goes on round past the edge,
		// mirrored about where it reaches it (2 times as far out as the edge is from the axis), so the far
		// side moves the other way, as a turning ball's does
		vec2 uv = bulge(q);
		if(seen.z >= 0. && d <= 1.) uv.x = sign(q.x) * 4. * sqrt(max(1. - q.y * q.y, 0.)) - uv.x;
		uv *= scale;
		float n = pattern(uv + moved, sharp) + level;
#endif
		// Desert either side of the equator, or on it if negative. The ice's edge follows the ground, and
		// shifts a little with noise drifting over it
		float lat = abs(q.y), iceShift = 0.;
		if(ice > 0.){
#ifdef NOISE_3D
			iceShift = .4 * noise3D(spun(on, turn + drift * ${2 * TURNS}.) * scale3 * 2. + offset3 + vec3(.29, .17, .53));
#else
			iceShift = .4 * noise(uv * 2. + moved * 2. + vec2(drift * 2., .29));
#endif
		}
		ground = vec4(n, n - highestAt + abs(desert) * (.12 - .5 * abs(lat - .25 * step(0., desert))), lat + (n + iceShift) * iceRough - 1. + ice * .48, -1);
		if(clouds > 0.){
			// The finer noise drifts a little faster, so the clouds change shape as they go
			${unpackAll("cloudScale")}
#ifdef NOISE_3D
			// Going round a little faster than the ground, rather than moving across it
			vec3 fine = scale3 * cloudScale;
			ground.w = noise3D(spun(on, turn + drift * ${TURNS}.) * fine * vec3(1, 2, 1) + offset3 + vec3(.37, .61, .23))
				+ .3 * noise3D(spun(on, turn + drift * ${3 * TURNS}.) * fine * vec3(2, 4, 2) + offset3) - .65 + .75 * clouds;
#else
			vec2 at = uv * cloudScale + moved * ceil(cloudScale);
			ground.w = noise(at * vec2(1, 2) + vec2(.37 + drift, .61)) + .3 * noise(at * vec2(2, 4) + vec2(drift * 3., 0)) - .65 + .75 * clouds;
#endif
		}
	}
	vec4 groundPx = fwidth(ground), groundW = groundPx + soft;

	// The corona's an outline, as the viewer sees it whichever way the star's turned, so its shape is the
	// noise as the star is seen straight on (as uv, but without the turn), which goes on round its edge
	// unbroken, or in the cube, where the ball's edge is, as fine as the flat one is there (2 times). In two
	// layers, flares being how far inside each this is, their edges widened as far in radii as the noise's
	// soft is. The noise is 1.5 at most, so beyond is how far past the furthest they could reach this is
	vec2 flares = vec2(-1);
	float beyond = d - 1. - corona * (2.6 + 3. * (1.5 + level) + 1.5 * soft);
	if(outside && corona > 0. && beyond < 2. * MARGIN * px){
#ifdef NOISE_3D
		float rim = noise3D(spun(toStar * vec3(p / max(d, 1e-5), 0), turn) * 2. * scale3 + offset3) + level;
#else
		float rim = pattern(bulge(vec2(p.x * ct + p.y * st, p.y * ct - p.x * st)) * scale + moved, sharp) + level;
#endif
		flares = 1. + corona * (vec2(1, 2.6) + vec2(1.6, 3) * rim) - d;
	}
	vec2 flaresW = fwidth(flares) + vec2(1.6, 3) * corona * soft;
#endif

	if(haze == vec3(0)) haze = lowest;
	// The light, turned by the tilt as q is
	vec2 light = vec2(cos(lightAngle * TAU), sin(lightAngle * TAU)), sun = vec2(light.x * ct + light.y * st, light.y * ct - light.x * st) * .64;
	vec3 surface = vec3(0);
	if(inside){
#ifdef BALL
		${unpackAll("lowestAt", "iceColor", "cloudColor", "cloudAlpha", "sharpLine")}
		float above = edge(ground.x, groundPx.x + soft * mix(1., ${SHARP_LINE}, sharpLine));
		surface = mix(low, high, above);
		surface = mix(surface, lowest, edge(-ground.x - lowestAt, groundW.x) * (1. - sharpLine * above));
		surface = mix(surface, highest, edge(ground.y, groundW.y) * above);
		surface = mix(surface, iceColor, edge(ground.z, groundW.z) * step(.001, ice));
		surface = mix(surface, cloudColor, edge(ground.w, groundW.w) * cloudAlpha);
#endif
		surface = mix(surface, haze * .05, edge(length(q - sun) - 1.15, px) * shadow);
	}

	// A soft glow, and in front of it, the corona, in two flat layers, the inner one brighter than most
	// of the ball. What has one shines: its glow is stronger, whiter close in, and adds to what's behind
	vec4 around = vec4(0);
	if(outside){
		float shines = step(.001, corona), glow = atmo > 0. ? max(1. - max(d - 1., 0.) / atmo, 0.) : 0.;
		around = vec4(mix(haze, high, shines * glow * glow * glow), 1. - .6 * shines) * glow * glow * (.6 + .3 * shines);
#ifdef BALL
		float flaring = shines * step(beyond, MARGIN * px);
		around = mix(around, vec4(high, 1), edge(flares.y, flaresW.y) * flaring * .4);
		around = mix(around, vec4(mix(high, highest, .6), 1), edge(flares.x, flaresW.x) * flaring);
#endif
		around *= param2.x;
	}

#ifdef RING
	// The ring or disk (RING_MEET), along the view's ray through p, by the view's depth t from where it passes
	// nearest the ball's middle. Round a hole, it curves towards it, by ringLens times 2 over the square
	// of how far it passes in radii in all, as light passing a mass does, steeply more the nearer: little
	// far out, and not at all round a ball without a lens. But never more than a radian, as light turned
	// further by the hole's edge would meet the disk again there, as a sliver round it. Over the hole,
	// where the ray goes in, less towards its middle, where it would turn every which way, and before
	// reaching the hole, cross the disk's plane in front of it, showing a speck of the disk. The curve
	// is a hyperbola, going from straight along k to straight along bent over about c either side of
	// there, so where it crosses the ring's plane is a quadratic's roots: from o + k t + (bent - k) u / 2,
	// where u = t + sqrt(t² + c²) goes from 0 to infinity as t does from minus infinity, so
	// t = (u² - c²) / 2u, the height across the plane is 0 where bent.y u² + 2 o.y u - k.y c² = 0. Each
	// crossing is the ring there, along the curve's tangent there, which a short way through the thin
	// ring is as good as the curve: k + (bent - k) (1 - s), through o + (bent - k) u s, with
	// s = c² / (u² + c²) as far as the ray's still to turn there. Seen from its edge, a root is 0, the
	// straight ray along it. Crossings whose slab the ray's in before the ball's surface (or its middle, past
	// its edge) are in front of it, the rest behind, where a hole's curved ray meets the far half of its disk
	// over and under it, as its light bent round it. The first crossing hides the second, even see-through
	${unpackAll("ringFrom", "ringWidth", "ringThick", "ringColor", "ringBands", "ringCount", "ringHeat", "ringDoppler", "ringFlow", "ringLens")}
	ringWidth = max(ringWidth, .01);
	float ringTo = ringFrom + ringWidth, isHot = step(.001, ringHeat), fullHeat = min(ringHeat * ${1 / HOT_FULL}, 1.), c2 = .25 * max(d * d, 1.);
	// A hot one's bits for these are ringDoppler and ringFlow (LAYOUT), which only it uses
	ringBands *= 1. - isHot;
	ringCount = floor(ringCount * (1. + ${ringOctaves()} * ${(RING_COUNT_MOST - 1) / FIELDS.get("ringWidth").hi}));
	vec3 warm = mix(ringColor, vec3(1), .4), o = toStar * vec3(p, 0.), k = toStar[2];
	// For each crossing: where it is, whether it's there, and whether it's in front of the ball
	vec2 hitA = vec2(0), hitB = vec2(0);
	vec3 atA = vec3(0), atB = vec3(0);
	bool isA = false, isB = false, frontA = false, frontB = false;
	float bend = min(ringLens * 2. * min(d, 1.) / max(d * d, 1.), 1.);
	vec3 bent = toStar * vec3(-p / max(d, 1e-5) * sin(bend), cos(bend)), turned = bent - k;
	// Not where the ray passes too far out to meet it: the curve comes no nearer the middle than straight
	// along bent, d * cos(bend), less how far it cuts the corner between that and k, sin(bend) * c / 2.
	// With room for how far its edges are smoothed
	bool meets = d * (1. - .5 * bend * bend - .25 * bend) < ringTo + .06 * isHot * ringWidth + max(px * 8., .04);
	if(meets){
		// The roots, the stable way: q / a and c' / q, for a u² + 2 b u + c' = 0. Where the ray only
		// grazes the plane, both are where it comes nearest, the second hidden by the first
		float qa = bent.y, qc = -k.y * c2, qd = o.y * o.y - qa * qc, root = sqrt(max(qd, 0.));
		float qq = -(o.y + (o.y < 0. ? -root : root));
		qq = abs(qq) < 1e-9 ? 1e-9 : qq;
		float u1 = qc / qq, u2 = abs(qa) < 1e-9 ? -1. : qq / qa;
		// In order along the ray. One that's less than 0 isn't there
		float uA = min(u1, u2), uB = max(u1, u2);
		float sA = c2 / (uA * uA + c2), sB = c2 / (uB * uB + c2);
		// In front of the ball is nearer than its surface (t < 0 past its edge), each crossing being at
		// t = (u² - c²) / 2u. Over the ball, only what's before its surface shows
		float near = -sqrt(max(1. - d * d, 0.));
		float tA = (uA * uA - c2) / (2. * (abs(uA) < 1e-9 ? 1e-9 : uA)), tB = (uB * uB - c2) / (2. * (abs(uB) < 1e-9 ? 1e-9 : uB));
		RING_MEET(o + turned * uA * sA, k + turned * (1. - sA), near - tA, d < 1., hitA, atA, frontA)
		RING_MEET(o + turned * uB * sB, k + turned * (1. - sB), near - tB, d < 1., hitB, atB, frontB)
		isA = uA >= 0. && uA <= 1e6; isB = uB >= 0. && uB <= 1e6;
	}
	vec3 atAW = fwidth(atA), atBW = fwidth(atB);
	vec2 heatA = vec2(0, ringTo), heatB = heatA;
	// Behind the ball, it only shows past its edge. Its heat's found even where the crossing isn't there,
	// as it may be in the next pixel
	bool showsA = meets && (frontA || outside) && RING_SHOWS(atA, atAW), showsB = meets && (frontB || outside) && RING_SHOWS(atB, atBW);
	if(isHot > 0. && (showsA || showsB)){
		float flow = fract(param3 * speed * ringFlow * ${TIME_PERIOD}.);
		if(showsA) RING_HEAT_AT(hitA, atA, heatA)
		if(showsB) RING_HEAT_AT(hitB, atB, heatB)
	}
	vec2 heatW = fwidth(vec2(heatA.x, heatB.x));
	vec4 bandA = vec4(0), bandB = vec4(0);
	if(isA && showsA) RING_SHADE(atA, atAW, heatA, heatW.x, bandA)
	if(isB && showsB) RING_SHADE(atB, atBW, heatB, heatW.y, bandB)
	bandB *= 1. - bandA.a / max(ringAlpha, 1e-5);
	vec4 nearBand = (frontA ? bandA : vec4(0)) + (frontB ? bandB : vec4(0)), farBand = bandA + bandB - nearBand;

	// A hot ring's halo, which only adds light, fading by a factor of e every haloWidth radii from it as
	// it's seen. Not from where rays cross the ring, as light bent round a hole would start and stop it in
	// hard edges where the bent ray stops crossing it, but from how far the ring looks from here (HALO),
	// so it changes smoothly across the view and as the star turns. The near half's is along the curve's
	// tangent (as above) as near as that half's inner edge comes, at depth -deep, and the whole ring's along
	// that at depth deep, where the far half is, so it follows the light bent round the hole. Both pass
	// through the one point, as u at one is c² / u at the other, so s is 1 - s. Over the ball only the near
	// half's shows, as it's always in front of it there, but less as the ring's seen face on, where neither
	// half's the nearer. Outside it, the brighter of the two. It's taken down a little, to end at 0 HALO_REACH
	// times haloWidth away, where the quad can end (extent())
	vec4 halo = vec4(0);
	if(isHot > 0.){
		float haloWidth = ${HALO_BASE} + ${HALO_PER_WIDTH} * ringWidth;
		float slant = length(k.xz), deep = slant * ringFrom, u = deep + sqrt(deep * deep + c2), s = c2 / (u * u + c2);
		vec3 meet = o + turned * u * s;
		float awayNear, awayAll = 1e6;
		HALO(meet, k + turned * s, false, awayNear)
		if(outside) HALO(meet, k + turned * (1. - s), true, awayAll)
		float lit = mix(exp(-min(awayNear, awayAll) / haloWidth), exp(-awayNear / haloWidth) * min(2. * slant, 1.), disc);
		lit = max(lit - ${exp(-HALO_REACH)}, 0.) * ${1 / (1 - exp(-HALO_REACH))};
		halo = vec4(warm, 0) * (${HALO_MIN} + ${1 - HALO_MIN} * ringHeat) * mix(${HALO_COOL}, 1., fullHeat) * ringAlpha * lit;
	}

	// Its shadow on the ball: where the way from there to the light, which is in front of the screen,
	// crosses the equator, in the star's own space
	if(shadow > 0. && d < 1.){
		vec3 toSun = vec3(sun, .77);
		float along = -q.y / toSun.y;
		if(along > 0.){
			float r = length(vec2(q.x, abs(seen.z)) + toSun.xz * along);
			surface *= 1. - .4 * ringAlpha * edge(r - ringFrom, px * 3.) * edge(ringTo - r, px * 3.);
		}
	}

	// Back to front: the glow, the ring behind the ball, the ball, the ring in front of it. Both of the
	// ring's parts go over the glow, so they show the same where they meet. The halo adds to all of it
	around = around * (1. - farBand.a) + farBand;
#endif
	color = mix(around, vec4(surface, 1), disc);
#ifdef RING
	color = color * (1. - nearBand.a) + nearBand + halo;
#endif
	color *= param2.y;
}`
}
const surfaceShader = (ball, ring, noiseKind) => {
	const shader = Shader(surfaceSource(ball, ring, noiseKind), { params: [UVEC4, UVEC4, VEC4, FLOAT, VEC4, VEC3, VEC3, VEC3], uniforms: noiseKind === "flat" ? FTEXTURE : [FTEXTURE, FTEXTURE] })
	if (noiseKind === "cube") shader.uniforms(noise, noise3D)
	else if (noiseKind === "flat") shader.uniforms(noise)
	// With an image, drawStarSurface() sets them
	return shader
}
// Each made once it's needed. Holes have no noise on their ball
const SHADERS = {}
// Which one a look needs: [ball, ring, noiseKind]
const kindOf = (look, noiseKind) => !has(look, "ringAlpha") ? [true, false, noiseKind]
	: ["low", "lowest", "high", "highest", "ice", "clouds", "corona"].some(name => has(look, name)) ? [true, true, noiseKind] : [false, true, "flat"]

const tiltOf = look => { const f = FIELDS.get("tilt"); return f.unpack(packValue(f, look.tilt ?? 0)) }

/**
 * A surface of a star of this color, from how it looks (FIELD_GROUPS' names, 0 for any left out). cube is
 * whether its noise is 3D, which has no seam, or flat, which is mirrored at the edge of the ball's far side.
 * image is one to use in place of the flat noise (from makeImageNoise()), or null
 */
export const makeSurface = (color, look, cube = true, image = null) => {
	const { atmo = 0, ringAlpha = 0, ringFrom = 1, ringWidth = 0, ringLens = 0, ringHeat = 0 } = look
	const kind = kindOf(look, cube ? "cube" : image ? "image" : "flat"), noiseKind = kind[2]
	// A hot disk's uneven edge reaches up to .06 of its width further (the shader's noise, up to 1.5, times
	// .04), and its halo past that
	const ring = ringAlpha ? max(ringFrom - 1 + ringWidth * (ringHeat ? 1.06 : 1), ringLens * .9) : 0
	const halo = ringAlpha && ringHeat ? haloWidth(ringWidth) : 0
	return {
		color, look, packed: packSurface(look), kind, shader: SHADERS[kind.join(" ")] ??= surfaceShader(...kind), image: noiseKind === "image" ? image : null,
		// In radians, as packed
		tilt: tiltOf(look) * PI / 180,
		/** How far all of it reaches from its middle, in radii */
		reach: 1 + max(atmo, coronaReach(look), ring + HALO_REACH * halo),
		/** The same, but for the end of its glow, too faint to matter */
		seen: 1 + max(atmo * .7, coronaReach(look) / 2, ring + 2 * halo),
		/** How far it reaches with its ring, if any, but not its glow, in radii */
		rings: ringAlpha ? max(1, ringFrom + ringWidth * (ringHeat ? 1.06 : 1)) : 1,
	}
}

// How far a surface reaches either side of its middle along an axis of the view, in radii, n being how
// much of the ring's own axis (a unit vector) is along it: 0 if the ring's seen from its edge along it, or
// 1 if it's flat across it. A black hole bends light from the ring's far side by up to
// 2 * ringLens / out² at out radii (see the shader), which shows it further out than it is
const extent = ({ look, reach }, n) => {
	const { atmo = 0, ringAlpha = 0, ringFrom = 1, ringWidth = 0, ringThick = 0, ringLens = 0, ringHeat = 0 } = look
	if (!ringAlpha) return reach
	const to = ringFrom + ringWidth * (ringHeat ? 1.06 : 1), across = to * sqrt(max(1 - n * n, 0)) + ringThick
	let out = max(across, 1)
	// Furthest where that's as far as the light is bent to: between this and what it'd be at this, halving it
	if (ringLens) {
		const bentTo = out => across + min(2 * ringLens / (out * out), 1) * (to + hypot(to, out / 2)) / 2
		let most = max(bentTo(out), out)
		for (let i = 0; i < 6; i++) {
			const middle = (out + most) / 2
			if (bentTo(middle) > middle) out = middle
			else most = middle
		}
		out = most
	}
	return min(reach, max(1 + atmo, 1 + coronaReach(look), out + (ringHeat ? HALO_REACH * haloWidth(ringWidth) : 0)))
}

// The image each shader was last given
const imageIn = new Map()
/**
 * The GLSL that draws a surface, as Gamma's Shader() takes it (see surfaceShader()), or with defined, taking
 * each field from a #define (fieldMacro()) rather than its packed words
 */
export const surfaceGLSL = (surface, defined = false) => surfaceSource(...surface.kind, defined)
/**
 * How far a surface reaches from its middle across the view and up it, in radii, turned by turn (as
 * drawStarSurface() takes it)
 */
export const surfaceExtent = (surface, turn = null) => {
	const ct = cos(surface.tilt), st = sin(surface.tilt)
	// The ring's own axis, as much of it as is along x and y (toStar in the shader, the other way)
	return { x: extent(surface, turn ? turn.b * ct - turn.a * st : -st), y: extent(surface, turn ? turn.e * ct - turn.d * st : ct) }
}

// Column v of the turn from the view to a star's own space, (x, y, z), then turned by its tilt, of cosine
// ct and sine st
const tiltColumn = (v, x, y, z, ct, st) => { v.x = ct * x + st * y; v.y = ct * y - st * x; v.z = z }
const place = vec4(), quad = vec4(), turnX = vec3(), turnY = vec3(), turnZ = vec3()
/**
 * A star of radius r at (x, y), as surface (from makeSurface()) says, time seconds in. turn is the
 * rotation from the view to the star's own space, as { a, b, c, d, e, f, g, h, i }, by columns (a
 * Transform3D works too), or null to see it straight on. lit is how opaque its atmosphere is, and
 * alpha how opaque all of it is
 */
export const drawStarSurface = (ctx, x, y, r, surface, time, turn = null, lit = 1, alpha = 1) => {
	const { a, b } = surface.packed, ct = cos(surface.tilt), st = sin(surface.tilt), room = 1.5 / ctx.pixelRatio()
	tiltColumn(turnX, turn ? turn.a : 1, turn ? turn.b : 0, turn ? turn.c : 0, ct, st)
	tiltColumn(turnY, turn ? turn.d : 0, turn ? turn.e : 1, turn ? turn.f : 0, ct, st)
	tiltColumn(turnZ, turn ? turn.g : 0, turn ? turn.h : 0, turn ? turn.i : 1, ct, st)
	// By the ring's own axis, as much of it as is along x and y (toStar in the shader, the other way), with
	// room for antialiasing the edge
	const ex = r * extent(surface, turnX.y) + room, ey = r * extent(surface, turnY.y) + room
	place.x = lit; place.y = alpha; place.z = ct; place.w = st
	quad.x = -ex / r; quad.y = -ey / r; quad.z = 2 * ex / r; quad.w = 2 * ey / r
	if (surface.image && imageIn.get(surface.shader) !== surface.image) {
		surface.shader.uniforms(noise, surface.image.texture)
		imageIn.set(surface.shader, surface.image)
	}
	ctx.shader = surface.shader
	ctx.drawRect(x - ex, y - ey, 2 * ex, 2 * ey, a, b, place, time / TIME_PERIOD % 1, quad, turnX, turnY, turnZ)
}
