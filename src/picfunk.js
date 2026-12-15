/// <reference path="../types/gamma-global.d.ts" />

// Picfunk (https://picfunk.art) projects: a .ppf file holds images and a GLSL function, vec4 main(vec2 uv),
// which Picfunk draws each pixel of its canvas with. The star's own shader goes in it whole, with what Gamma
// gives it (its params, the noise's textures) made constants and images of Picfunk's

import { FIELD_GROUPS, FIELDS, IMAGE_SIZE, NOISE, NOISE_3D, NOISE_SIZE, TIME_PERIOD, fieldMacro, packValue, surfaceGLSL } from "./surface.js"
import { rounded, toLongHex } from "./format.js"

// A grey PNG w by h, light(x, y) being how light each pixel is, 0 to 255, y from the bottom: Picfunk turns
// images upside down, so the bottom row is at uv.y = 0, as Gamma's textures' first row is
const greyPNG = (w, h, light) => {
	const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), image = new ImageData(w, h)
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		const i = ((h - 1 - y) * w + x) * 4
		image.data[i] = image.data[i + 1] = image.data[i + 2] = light(x, y)
		image.data[i + 3] = 255
	}
	c.getContext("2d").putImageData(image, 0, 0)
	return new Promise((done, fail) => c.toBlob(b => b ? done(b) : fail(new Error("Couldn't make a PNG")), "image/png"))
}
// The cube of noise as a grid of its layers, each with PAD pixels of the other side of it round it, so
// smoothing never reaches the next one
const PAD = 2, TILE = NOISE_SIZE + 2 * PAD, ACROSS = 8, CUBE_SIZE = TILE * ACROSS
const cubePNG = () => greyPNG(CUBE_SIZE, CUBE_SIZE, (x, y) => {
	const n = NOISE_SIZE, layer = floor(y / TILE) * ACROSS + floor(x / TILE)
	const at = v => ((v % TILE - PAD) % n + n) % n
	return NOISE_3D.data[layer * n * n + at(y) * n + at(x)]
})

// A float, as GLSL takes it
const float = v => {
	const text = `${+v.toPrecision(8)}`
	return /[.e]/.test(text) ? text : text + "."
}
const vec = (...v) => `vec${v.length}(${v.map(float).join(", ")})`

// Each of these smooths 4 samples into one with a cubic B-spline, as the textures the shader has in Gamma
// already are, or as it does with the cube. Picfunk's images are 8 bits, which is all the noise has, and the
// image is in 0 to 1, as -1.5 to 1.5
const NOISE_GLSL = `// The flat noise, smoothed by a cubic B-spline from 4 samples
float noise(vec2 uv){
	vec2 at = uv * ${NOISE_SIZE}. - .5, f = fract(at), i = at - f, g = 1. - f;
	vec2 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., a = w0 + w1, b = 1. - a;
	vec2 lo = (i - .5 + w1 / a) / ${NOISE_SIZE}., hi = (i + 1.5 + w3 / b) / ${NOISE_SIZE}.;
	float v = (textureLod(images.noise, lo, 0.).r * a.x + textureLod(images.noise, vec2(hi.x, lo.y), 0.).r * b.x) * a.y
		+ (textureLod(images.noise, vec2(lo.x, hi.y), 0.).r * a.x + textureLod(images.noise, hi, 0.).r * b.x) * b.y;
	return (v * 2. - 1.) * 1.5;
}
`
const CUBE_GLSL = `// The cube of noise, its layers side by side in images.cube, ${ACROSS} across, each with ${PAD} pixels of the
// other side of it round it. at is in pixels of a layer
float layer(vec2 at, float z){
	return textureLod(images.cube, (vec2(mod(z, ${ACROSS}.), floor(z / ${ACROSS}.)) * ${TILE}. + ${PAD}. + at) / ${CUBE_SIZE}., 0.).r;
}
#define CUBE_LAYER(z) ((layer(lo, z) * a.x + layer(vec2(hi.x, lo.y), z) * b.x) * a.y + (layer(vec2(lo.x, hi.y), z) * a.x + layer(hi, z) * b.x) * b.y)
// Smoothed by a cubic B-spline, 4 samples in each of 4 layers
float noise3D(vec3 at){
	at = at * ${NOISE_SIZE}. - .5;
	vec3 f = fract(at), i = mod(at - f, ${NOISE_SIZE}.), g = 1. - f;
	vec3 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., a = w0 + w1, b = 1. - a;
	vec2 lo = i.xy - .5 + w1.xy / a.xy, hi = i.xy + 1.5 + w3.xy / b.xy;
	float v = dot(vec4(CUBE_LAYER(mod(i.z - 1., ${NOISE_SIZE}.)), CUBE_LAYER(i.z), CUBE_LAYER(mod(i.z + 1., ${NOISE_SIZE}.)), CUBE_LAYER(mod(i.z + 2., ${NOISE_SIZE}.))),
		vec4(w0.z, w1.z, b.z - w3.z, w3.z));
	return (v * 2. - 1.) * 1.5;
}
`
const PATTERN_GLSL = `// The image used in place of the noise, sharp being the mipmap to take it from
float pattern(vec2 uv, float sharp){ return (textureLod(images.pattern, uv, sharp).r - .5) * 3.; }
`

// The shader's own switches, as surfaceGLSL() puts them at its top
const SWITCHES = /^#define (BALL|RING|NOISE_3D|IMAGE)\n/gm
// What each group of fields is
const GROUPS = {
	Shades: "Its shades, from darkest to lightest, and where the pattern turns from one to the next",
	Noise: "Its pattern: how fine, how stretched, which part of it, how fast it moves, and its tilt, in degrees",
	World: "Its ground: desert, ice, and its shadow",
	Sky: "What's over it: its glow, corona and clouds",
	Ring: "Its ring",
	Special: "A black hole's disk, and how smoothly its shades blend",
}
// A field's value, as the shader has it once it's unpacked
const defined = (f, v) => {
	const to = v => float(f.unpack(packValue(f, v ?? 0)))
	if (!f.isColor) return to(v)
	v ??= { x: 0, y: 0, z: 0 }
	return `vec3(${to(v.x)}, ${to(v.y)}, ${to(v.z)})`
}

/**
 * The GLSL for Picfunk that draws surface (from makeSurface()) as view (like stage.view) has it, its time
 * going on from view.time, speed times as fast as Picfunk's t, over images.background if background.
 * Everything that can be changed is a #define at its top, which readPicfunkProject() reads back
 */
export const picfunkCode = (surface, view, speed, background, recipe) => {
	const [, , noiseKind] = surface.kind, { h, r, turn: m } = view
	// The shader's own noise functions, which sample Gamma's textures, give way to these
	let body = surfaceGLSL(surface, true)
		.replace(/^float noise\(vec2 uv\)\{.*\n/m, "")
		.replace(/^float pattern\(vec2 uv, float sharp\)\{.*\n/m, "")
		.replace(/^(\/\/.*\n)?float noise3D\(vec3 at\)\{[\s\S]*?\n\}\n/m, "")
		.replace("void main(){", "void drawStar(){")
	const switches = body.match(SWITCHES) ?? []
	body = body.replace(SWITCHES, "").trim()
	const code = body.replace(/\/\/.*/g, ""), macros = new Set(Array.from(FIELDS.keys(), fieldMacro))
	if (/\buni\d|\bparam[01]\b|\bvoid main\(/.test(code) || [...code.matchAll(/#define (\w+)/g)].some(([, name]) => macros.has(name)))
		throw new Error("The star's shader has changed in a way this can't follow")
	const fields = Object.entries(FIELD_GROUPS).map(([group, list]) => `// ${GROUPS[group] ?? group}\n` + list.map(f => {
		const value = defined(f, surface.look[f.name])
		return `#define ${fieldMacro(f.name)} ${value}${f.isColor ? ` // ${toLongHex(rounded(f, surface.look[f.name]))}` : ""}`
	}).join("\n")).join("\n")
	return `// Recipe: ${recipe}
// Made with the star editor, which can open this file again. Everything that can be changed is defined up
// here. The rest is the star editor's own shader, then main()

// Which parts of the shader it uses: BALL (anything on its ball, or a corona), RING, and the ball's pattern from
// the cube of noise (NOISE_3D), from an image (IMAGE), or the flat noise
${switches.join("").trim()}

${fields}

// Where it is, as a part of the canvas, and its radius, as a part of the canvas's height. The time it starts
// from and how fast it goes, in seconds. How it's turned: the rotation from the view to its own space, where
// it's seen straight on, before its tilt
#define CENTER vec2(.5)
#define RADIUS ${float(r / h)}
#define TIME_START ${float(view.time % TIME_PERIOD)}
#define TIME_SPEED ${float(speed)}
#define TURN mat3(${[m.a, m.b, m.c, m.d, m.e, m.f, m.g, m.h, m.i].map(float).join(", ")})

// What main() fills in for drawStar(): how opaque its atmosphere and all of it are, and the cosine and sine of its
// tilt, the time, in ${TIME_PERIOD}s of seconds, where the canvas is around it (its bottom left corner and its size, in
// radii), the columns of TURN, then turned by the tilt, where this pixel is on the canvas (0 to 1), and the color
// drawn there
vec4 param2, param4;
float param3;
vec3 param5, param6, param7;
vec2 pos;
vec4 color;

${NOISE_GLSL}${noiseKind === "cube" ? CUBE_GLSL : ""}${noiseKind === "image" ? PATTERN_GLSL : ""}
${body}

vec4 main(vec2 uv){
	float ct = cos(radians(TILT)), st = sin(radians(TILT));
	mat3 turn = mat3(ct, -st, 0., st, ct, 0., 0., 0., 1.) * TURN;
	param2 = vec4(1, 1, ct, st);
	param3 = fract((TIME_START + t * TIME_SPEED) / ${TIME_PERIOD}.);
	vec2 radii = size / (RADIUS * size.y);
	param4 = vec4(-CENTER * radii, radii);
	param5 = turn[0]; param6 = turn[1]; param7 = turn[2];
	pos = uv;
	drawStar();
	return ${background ? "color + texture(images.background, uv) * (1. - color.a)" : "color"};
}
`
}

const encoder = new TextEncoder(), decoder = new TextDecoder()
// Each string ends in a byte of 255, which UTF-8 never has
const END = new Uint8Array([255])
/**
 * A Picfunk project of a canvas w by h pixels, with code (GLSL) and images ({ name: Blob }), as a Blob, with
 * fields ({ name: text }), which Picfunk ignores, and tail (a Blob, or null) after everything, which it ignores
 * too. Picfunk's own export settings in it are PNG at full quality
 */
export const picfunkProject = (w, h, code, images, fields = {}, tail = null) => {
	const head = [], blobs = []
	for (const [name, blob] of Object.entries(images)) {
		// Its type and name, then its options (0: repeating, smooth) and length, in 6 bytes
		const size = new Uint8Array(7), n = blob.size, high = floor(n / 2 ** 32)
		size.set([0, high >> 8 & 255, high & 255, n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255])
		head.push(encoder.encode(blob.type), END, encoder.encode(name), END, size)
		blobs.push(blob)
	}
	// An empty type ends the images. Then the canvas's size less 1, how long a loop is (0 for none), the frame
	// rate (0 for the screen's), the export format (0, PNG), its quality (255) and a GIF setting it doesn't use
	const block = new DataView(new ArrayBuffer(16))
	block.setUint16(0, w - 1)
	block.setUint16(2, h - 1)
	block.setUint8(13, 255)
	block.setUint16(14, 65535)
	// Then named strings, the code's name being empty, and Picfunk using only that
	head.push(END, new Uint8Array(block.buffer), END, encoder.encode(code), END)
	for (const [name, text] of Object.entries(fields)) head.push(encoder.encode(name), END, encoder.encode(text), END)
	const length = head.reduce((sum, part) => sum + part.length, 0), start = new Uint8Array(8)
	// 255, "PF", and how long what's above is, in 5 bytes
	start.set([255, 80, 70, floor(length / 2 ** 32), length >>> 24, length >> 16 & 255, length >> 8 & 255, length & 255])
	return new Blob([start, ...head, ...blobs, ...tail ? [tail] : []], { type: "application/octet-stream" })
}

/**
 * Reads a Picfunk project, as Picfunk does: { w, h, code, images ({ name: Blob }), fields (its other named
 * strings, { name: text }), tail (a Blob of what's after its images) }. Fails if it isn't one
 */
export const readPicfunkProject = async file => {
	const wrong = why => new Error(`That isn't a Picfunk project: ${why}`)
	const start = new Uint8Array(await file.slice(0, 8).arrayBuffer())
	if (start.length < 8 || start[0] !== 255 || start[1] !== 80 || start[2] !== 70) throw wrong("it doesn't start as one does")
	const length = (start[3] * 256 + start[4]) * 2 ** 24 + (start[5] << 16 | start[6] << 8 | start[7])
	if (file.size < 8 + length) throw wrong("it's cut short")
	const head = new Uint8Array(await file.slice(8, 8 + length).arrayBuffer())
	let i = 0, at = 8 + length
	const text = () => {
		const end = head.indexOf(255, i)
		if (end < 0) throw wrong("it's cut short")
		const s = decoder.decode(head.subarray(i, end))
		i = end + 1
		return s
	}
	const images = {}
	for (let type; (type = text());) {
		const name = text()
		if (i + 7 > head.length) throw wrong("it's cut short")
		const n = (head[i + 1] * 256 + head[i + 2]) * 2 ** 32 + (head[i + 3] * 2 ** 24 + (head[i + 4] << 16 | head[i + 5] << 8 | head[i + 6]))
		i += 7
		images[name] = file.slice(at, at += n, type)
	}
	const block = new DataView(head.buffer, head.byteOffset + i, 16)
	const w = block.getUint16(0) + 1, h = block.getUint16(2) + 1, fields = {}
	i += 16
	let code = ""
	while (i < head.length) {
		const name = text(), value = text()
		if (name) fields[name] = value
		else code = value
	}
	return { w, h, code, images, fields, tail: at < file.size ? file.slice(at) : null }
}

const number = text => {
	const v = parseFloat(text)
	return Number.isFinite(v) ? v : null
}
/**
 * What a project's code (from picfunkCode(), maybe changed since) says, from its #defines and its recipe
 * comment: { recipe (text, or null), fields ({ name: value }), noise ("cube", "image" or "flat"), turn (as
 * stage.view has it, or null), time (or null) }
 */
export const readPicfunkCode = code => {
	const macros = new Map()
	for (const [, name, value] of code.matchAll(/^[ \t]*#define[ \t]+(\w+)(?:[ \t]+([^\n]*?))?[ \t]*(?:\/\/[^\n]*)?$/gm)) macros.set(name, value ?? "")
	const fields = {}
	for (const [name, f] of FIELDS) {
		const value = macros.get(fieldMacro(name))
		if (value === undefined) continue
		if (f.isColor) {
			const parts = /^vec3\s*\(([^)]*)\)$/.exec(value)?.[1].split(",").map(number)
			if (!parts || parts.some(v => v === null) || (parts.length !== 1 && parts.length !== 3)) continue
			const [x, y = x, z = x] = parts
			fields[name] = { x, y, z }
		} else if (number(value) !== null) fields[name] = number(value)
	}
	const turn = /^mat3\s*\(([^)]*)\)$/.exec(macros.get("TURN") ?? "")?.[1].split(",").map(number)
	return {
		recipe: /^\/\/ Recipe: (.+)$/m.exec(code)?.[1].trim() ?? null, fields,
		noise: macros.has("NOISE_3D") ? "cube" : macros.has("IMAGE") ? "image" : "flat",
		turn: turn?.length === 9 && turn.every(v => v !== null) ? Object.fromEntries("abcdefghi".split("").map((k, i) => [k, turn[i]])) : null,
		time: number(macros.get("TIME_START") ?? ""),
	}
}

/** The images picfunkCode()'s GLSL needs for surface, with background (a Blob) if there is one */
export const picfunkImages = async (surface, background) => {
	const kind = surface.kind[2], images = { noise: await greyPNG(NOISE_SIZE, NOISE_SIZE, (x, y) => NOISE.data[y * NOISE_SIZE + x]) }
	if (kind === "cube") images.cube = await cubePNG()
	if (kind === "image") images.pattern = await greyPNG(IMAGE_SIZE, IMAGE_SIZE, (x, y) => surface.image.full[y * IMAGE_SIZE + x])
	if (background) images.background = background
	return images
}
