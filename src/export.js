/// <reference path="../types/gamma-global.d.ts" />

// Exporting what's on the stage: as a picture, a GIF, a video or a Picfunk project, drawn again offscreen
// at a size of its own. Its settings are kept, and how it's going shows in toasts

import { surfaceExtent } from "./surface.js"
import { picfunkCode, picfunkImages, picfunkProject, readPicfunkCode, readPicfunkProject } from "./picfunk.js"
import { parseRecipe, parseSettings, showSettings } from "./format.js"
import { openImage } from "./images.js"
import { SKY_DEFAULTS } from "./sky.js"
import { keepSaved, loadSaved } from "./saved.js"
import { store } from "./store.js"
import { stage } from "./stage.js"
import { choice, h, slider, toggle } from "./ui.js"

// noun: what it's called in a sentence. clear: whether it can have a transparent background. lossy: whether it has a quality. moving: whether it's animated
const FORMATS = {
	png: { noun: "a PNG", label: "PNG", type: "image/png", ext: "png", clear: true },
	jpeg: { noun: "a JPEG", label: "JPEG", type: "image/jpeg", ext: "jpg", lossy: true },
	webp: { noun: "a WebP", label: "WebP", type: "image/webp", ext: "webp", clear: true, lossy: true },
	gif: { noun: "a GIF", label: "GIF", ext: "gif", lossy: true, moving: true },
	video: { noun: "a video", label: "Video", ext: "webm", lossy: true, moving: true },
	picfunk: { noun: "a Picfunk project", label: "Picfunk", ext: "ppf", clear: true },
}
const SAVE_KEY = "star-export", DEFAULTS = { format: "png", scale: 2, clear: false, fit: false, quality: .8, seconds: 4, fps: 30, dither: true }
// The most pixels a side, which GPUs can all draw
const MOST = 8192
const settings = { ...DEFAULTS, ...loadSaved(SAVE_KEY, Object.keys(DEFAULTS)) }
if (!(settings.format in FORMATS)) settings.format = DEFAULTS.format
const save = () => keepSaved(SAVE_KEY, settings)

// ---- Toasts

/** Shows text for a while, or until it's done() if it stays, click() being called when it's clicked */
export const toast = (text, { kind = "", stays = false, click = null } = {}) => {
	const el = h("div", { class: `toast ${kind}`, role: "status" }, text)
	if (click) el.classList.add("clickable"), el.addEventListener("click", click)
	document.getElementById("toasts").append(el)
	const done = (text, kind = "") => {
		el.textContent = text
		el.className = `toast ${kind}`
		el.removeEventListener("click", click)
		setTimeout(() => el.remove(), 5000)
	}
	if (!stays) setTimeout(() => el.remove(), 5000)
	return { set: text => { el.textContent = text }, done }
}

// ---- Drawing it offscreen

/** What's exported: the view, w by h CSS pixels (all the stage, or only the star with fit), and W by H pixels */
const frameOf = (format = settings.format) => {
	const view = stage.view, f = FORMATS[format]
	if (settings.fit) {
		const reach = surfaceExtent(store.surface, view.turn)
		view.w = 2 * (view.r * reach.x + 1); view.h = 2 * (view.r * reach.y + 1)
	}
	const scale = min(settings.scale, MOST / max(view.w, view.h))
	let W = max(1, round(view.w * scale)), H = max(1, round(view.h * scale))
	// Videos are in halves as wide and tall for their colors
	if (format === "video") W += W & 1, H += H & 1
	return { ...view, w: W / scale, h: H / scale, W, H, clear: settings.clear && !!f.clear }
}
// Draws the scene into a texture, and copies it to a 2D canvas, the right way up, not premultiplied
const painter = frame => {
	const { W, H, clear } = frame, target = Texture(W, H, 1, 0, Formats.RGBA), draw = Drawable()
	draw.setTarget(0, target)
	const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H }), c = canvas.getContext("2d"), image = new ImageData(W, H), out = image.data, row = W * 4
	return {
		canvas, c,
		async paint(time, star = true) {
			stage.drawScene(draw, frame, time, !clear, star)
			const data = await target.readData()
			for (let y = 0; y < H; y++) {
				const from = (H - 1 - y) * row, to = y * row
				if (!clear) out.set(data.subarray(from, from + row), to)
				else for (let i = 0; i < row; i += 4) {
					const a = data[from + i + 3], k = a ? 255 / a : 0
					out[to + i] = data[from + i] * k; out[to + i + 1] = data[from + i + 1] * k; out[to + i + 2] = data[from + i + 2] * k; out[to + i + 3] = a
				}
			}
			c.putImageData(image, 0, 0)
		},
		done() { target.delete() },
	}
}
const blobOf = (canvas, type, quality) => new Promise((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error("The browser couldn't make it")), type, quality))
// Loads a script that isn't a module, once
const scripts = {}
const loadScript = src => scripts[src] ??= new Promise((done, fail) => document.head.append(h("script", { src, onload: done, onerror: () => fail(new Error(`Couldn't load ${src}`)) })))

class Cancelled extends Error {}

// ---- Each format

const picture = async (frame, f) => {
	const p = painter(frame)
	try {
		await p.paint(frame.time)
		const blob = await blobOf(p.canvas, f.type, settings.quality)
		// Browsers that can't make a type make a PNG
		if (blob.type !== f.type) toast(`This browser can't make ${f.label}s, so it's a PNG.`, { kind: "warn" })
		return { blob, ext: blob.type === f.type ? f.ext : "png" }
	} finally { p.done() }
}

const picfunk = async frame => {
	let background = null
	if (!frame.clear) {
		// The background alone, which the project draws the star over
		const p = painter(frame)
		try {
			await p.paint(frame.time, false)
			background = await blobOf(p.canvas, "image/png")
		} finally { p.done() }
	}
	const { surface } = store, code = picfunkCode(surface, frame, stage.speed, background, store.text), image = store.noise3D ? null : store.image
	// All of what's being edited, for opening it again, in a field Picfunk ignores, with the image after the rest
	const state = {
		version: 1, recipe: store.text, noise3D: store.noise3D, image: image && { name: image.name, type: image.blob.type }, invert: store.invert,
		sky: showSettings(store.sky), turn: frame.turn, time: frame.time,
	}
	const blob = picfunkProject(frame.W, frame.H, code, await picfunkImages(surface, background), { [STATE]: JSON.stringify(state) }, image?.blob)
	return { blob, ext: "ppf" }
}
// The name of the field that has that
const STATE = "star-editor"

/**
 * Opens a Picfunk project exported here: all of what was being edited, from the field it's kept in, or if
 * Picfunk's saved it since, which leaves that out, from the #defines at the top of its code
 */
export const openProject = async file => {
	const shown = toast(`Opening ${file.name}…`, { stays: true })
	try {
		const project = await readPicfunkProject(file)
		let state = null
		try { state = JSON.parse(project.fields[STATE]) } catch {}
		let recipe, noise3D, image = null, invert = false, sky = null, turn, time
		if (state?.version === 1) {
			recipe = parseRecipe(state.recipe)
			noise3D = !!state.noise3D
			if (state.image && project.tail) image = new File([project.tail], state.image.name, { type: state.image.type })
			invert = !!state.invert
			sky = state.sky
			turn = state.turn
			time = state.time
		} else {
			const code = readPicfunkCode(project.code)
			if (!Object.keys(code.fields).length) throw new Error("it wasn't made here")
			try { recipe = parseRecipe(code.recipe) } catch { recipe = { ...store.recipe } }
			// What's defined wins over the recipe, as it may have been changed in Picfunk
			recipe.overrides = { ...recipe.overrides, ...code.fields }
			noise3D = code.noise === "cube"
			// The image as the project has it, made ready for the shader already, which comes out much the same
			if (code.noise === "image" && project.images.pattern) image = new File([project.images.pattern], "pattern.png", { type: project.images.pattern.type })
			turn = code.turn
			time = code.time
		}
		const opened = image && await openImage(image)
		store.setNoise3D(noise3D)
		if (opened || store.image) store.setImage(opened)
		if (opened && invert) await store.setInvert(true)
		store.setRecipe(recipe)
		if (sky) store.setSky(parseSettings(sky, SKY_DEFAULTS))
		stage.restore(turn, time)
		shown.done(state ? `Opened ${file.name}` : `Opened ${file.name}, from its code, as Picfunk saved it`, "good")
	} catch (e) {
		console.error(e)
		shown.done(`Couldn't open ${file.name}: ${e?.message ?? e}`, "bad")
	}
}
/** Lets the player choose a project to open */
export const chooseProject = () => {
	const input = h("input", { type: "file", accept: ".ppf,.pf", onchange: () => { if (input.files[0]) openProject(input.files[0]) } })
	input.click()
}

// The frames of an animation, from what's on the stage, as time passes as it does there
async function* frames(frame, progress, running) {
	const p = painter(frame), count = max(1, round(settings.seconds * settings.fps))
	try {
		for (let i = 0; i < count; i++) {
			if (running.cancelled) throw new Cancelled()
			await p.paint(frame.time + i / settings.fps * stage.speed)
			progress(i / count)
			yield { i, canvas: p.canvas, c: p.c }
		}
	} finally { p.done() }
}

const gif = async (frame, progress, running) => {
	await loadScript("vendor/gif.js")
	// gif.js's quality is how many pixels it skips when choosing colors, 1 being none: this is Picfunk's curve
	const SKIP = .0471012869725, skip = round(log(SKIP + settings.quality * (1 - SKIP)) * -9.491221581 + 1)
	const encoder = new GIF({
		workers: min(navigator.hardwareConcurrency || 4, 8), workerScript: "vendor/gif.worker.js", quality: skip,
		width: frame.W, height: frame.H, dither: settings.dither ? "FloydSteinberg-serpentine" : false, repeat: 0,
	})
	running.cancel = () => encoder.abort()
	// GIFs count time in 100ths of a second
	const delay = round(100 / settings.fps) * 10
	for await (const { c } of frames(frame, t => progress(t / 2), running)) encoder.addFrame(c, { copy: true, delay })
	return new Promise((done, fail) => {
		encoder.on("progress", t => progress(.5 + t / 2))
		encoder.on("finished", blob => done({ blob, ext: "gif" }))
		encoder.on("abort", () => fail(new Cancelled()))
		encoder.render()
	})
}

// WebM's codecs, best first, as WebCodecs and the muxer name them
const CODECS = [["vp09.00.40.08", "V_VP9"], ["av01.0.08M.08", "V_AV1"], ["vp8", "V_VP8"]]
const bitrateOf = quality => round(5e4 * 1e3 ** quality)
const video = async (frame, progress, running) => {
	const { W, H } = frame, fps = settings.fps, bitrate = bitrateOf(settings.quality)
	let chosen = null
	if (globalThis.VideoEncoder) for (const [codec, name] of CODECS) {
		const config = { codec, width: W, height: H, bitrate, framerate: fps }
		try {
			if ((await VideoEncoder.isConfigSupported(config)).supported) { chosen = { config, name }; break }
		} catch {}
	}
	if (!chosen) return recordVideo(frame, progress, running, bitrate)
	await loadScript("vendor/webm-muxer.js")
	const muxer = new WebMMuxer.Muxer({ target: new WebMMuxer.ArrayBufferTarget(), video: { codec: chosen.name, width: W, height: H, frameRate: fps } })
	let failed = null
	const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { failed = e } })
	encoder.configure(chosen.config)
	try {
		for await (const { i, canvas } of frames(frame, progress, running)) {
			const picture = new VideoFrame(canvas, { timestamp: round(i * 1e6 / fps), duration: round(1e6 / fps) })
			encoder.encode(picture, { keyFrame: i % (fps * 2) === 0 })
			picture.close()
			// Not too far ahead of the encoder
			while (encoder.encodeQueueSize > 4 && !failed) await new Promise(next => setTimeout(next, 4))
			if (failed) throw failed
		}
		await encoder.flush()
		if (failed) throw failed
	} finally { if (encoder.state !== "closed") encoder.close() }
	muxer.finalize()
	return { blob: new Blob([muxer.target.buffer], { type: "video/webm" }), ext: "webm" }
}
// Without WebCodecs, the browser records the frames as they're shown, in whatever format it can, which
// takes as long as the video lasts
const recordVideo = async (frame, progress, running, bitrate) => {
	const type = ["video/webm;codecs=vp9", "video/webm", "video/mp4"].find(type => globalThis.MediaRecorder?.isTypeSupported(type))
	if (!type) throw new Error("This browser can't make videos")
	const canvas = Object.assign(document.createElement("canvas"), { width: frame.W, height: frame.H })
	const stream = canvas.captureStream(0), track = stream.getVideoTracks()[0], recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrate }), parts = []
	recorder.ondataavailable = e => parts.push(e.data)
	const stopped = new Promise(done => { recorder.onstop = done })
	recorder.start()
	const start = performance.now()
	try {
		for await (const { i, canvas: from } of frames(frame, progress, running)) {
			canvas.getContext("2d").drawImage(from, 0, 0)
			track.requestFrame()
			const wait = start + (i + 1) * 1000 / settings.fps - performance.now()
			if (wait > 0) await new Promise(next => setTimeout(next, wait))
		}
	} finally { recorder.stop(); track.stop() }
	await stopped
	const blob = new Blob(parts, { type: recorder.mimeType })
	return { blob, ext: blob.type.includes("mp4") ? "mp4" : "webm" }
}

// ---- Running one

let running = null
/** Exports what's on the stage as the settings say, and downloads it */
export const runExport = async () => {
	if (running) return toast("It's still exporting the last one.", { kind: "warn" })
	const f = FORMATS[settings.format], frame = frameOf()
	const state = running = { cancelled: false, cancel: null }
	const shown = toast(`Exporting ${f.noun}…`, { stays: true, click: f.moving ? () => {
		state.cancelled = true
		state.cancel?.()
	} : null })
	const progress = t => shown.set(`Exporting ${f.noun}: ${round(t * 100)}%. Click to cancel`)
	try {
		const { blob, ext } = f.moving ? await (settings.format === "gif" ? gif : video)(frame, progress, state)
			: settings.format === "picfunk" ? await picfunk(frame) : await picture(frame, f)
		download(blob, `${store.recipe.category}-${store.recipe.seed}.${ext}`)
		shown.done(`Exported ${frame.W} × ${frame.H}, ${sizeOf(blob.size)}`, "good")
	} catch (e) {
		if (e instanceof Cancelled || state.cancelled) shown.done("Export cancelled")
		else {
			console.error(e)
			shown.done(`Couldn't export: ${e?.message ?? e}`, "bad")
		}
	} finally { running = null }
}
const sizeOf = bytes => bytes < 1e3 ? `${bytes} bytes` : bytes < 1e6 ? `${round(bytes / 1e3)} kB` : `${(bytes / 1e6).toFixed(1)} MB`
const download = (blob, name) => {
	const a = h("a", { href: URL.createObjectURL(blob), download: name })
	a.click()
	setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

// ---- Its settings

const visible = (widget, shows) => ({ el: widget.el, refresh: () => {
	widget.el.hidden = !shows()
	widget.refresh()
} })
const format = () => FORMATS[settings.format]
const set = change => {
	Object.assign(settings, change)
	save()
	refresh()
}
let refresh = () => {}

/** The export settings, in popup, with a button to export */
export const startExport = (button, popup) => {
	const size = h("p", { class: "hint" })
	const widgets = [
		choice({ label: "Format", options: Object.entries(FORMATS).map(([value, { label }]) => ({ value, label, title: label })), get: () => settings.format, set: format => set({ format }) }),
		choice({ label: "Size", options: [1, 2, 3, 4].map(value => ({ value, label: `${value}×`, title: `${value} times as big as the stage` })), get: () => settings.scale, set: scale => set({ scale }) }),
		{ el: size, refresh: () => {
			const { W, H } = frameOf()
			size.replaceChildren(`${W} × ${H} pixels`, ...settings.format === "picfunk"
				? [". A project for ", h("a", { href: "https://picfunk.art", target: "_blank", rel: "noopener" }, "Picfunk.art"), ": the star as GLSL to edit, over the background as an image."] : [])
		} },
		toggle({ label: "Fit to the star", hint: "Only as big as the star and its glow and ring", get: () => settings.fit, set: fit => set({ fit }) }),
		visible(toggle({ label: "Transparent", hint: "Without the background", get: () => settings.clear, set: clear => set({ clear }) }), () => format().clear),
		visible(slider({ label: "Quality", lo: 0, hi: 1, step: .01, get: () => settings.quality, set: quality => set({ quality: clamp(quality, 0, 1) }),
			show: v => settings.format === "video" ? `${(bitrateOf(v) / 1e6).toFixed(1)} Mb/s` : `${round(v * 100)}%` }), () => format().lossy),
		visible(slider({ label: "Length", lo: 1, hi: 20, step: .5, get: () => settings.seconds, set: seconds => set({ seconds: clamp(seconds, .1, 60) }), show: v => `${v} s` }), () => format().moving),
		visible(choice({ label: "Frame rate", options: [15, 20, 25, 30, 50, 60].map(value => ({ value, label: `${value}`, title: `${value} frames a second` })), get: () => settings.fps, set: fps => set({ fps }) }), () => format().moving),
		visible(toggle({ label: "Dither", hint: "Mixes the GIF's few colors into smoother gradients", get: () => settings.dither, set: dither => set({ dither }) }), () => settings.format === "gif"),
	]
	const go = h("button", { type: "button", class: "button main", onclick: () => { close(); runExport() } }, "Export")
	popup.append(h("h2", {}, "Export"), ...widgets.map(w => w.el), go)
	refresh = () => { for (const w of widgets) w.refresh() }
	const close = () => {
		popup.hidden = true
		button.setAttribute("aria-expanded", false)
	}
	button.setAttribute("aria-expanded", false)
	button.addEventListener("click", () => {
		if (!popup.hidden) return close()
		popup.hidden = false
		button.setAttribute("aria-expanded", true)
		refresh()
	})
	addEventListener("pointerdown", e => { if (!popup.hidden && !popup.contains(e.target) && !button.contains(e.target)) close() })
	addEventListener("keydown", e => {
		if (e.key === "Escape" && !popup.hidden) close(), button.focus()
		if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
			e.preventDefault()
			runExport()
		}
		if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "o") {
			e.preventDefault()
			chooseProject()
		}
	})
	// Projects dropped on the page open
	addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault() })
	addEventListener("drop", e => {
		const file = [...e.dataTransfer?.files ?? []].find(f => /\.p?pf$/i.test(f.name))
		if (!file) return
		e.preventDefault()
		openProject(file)
	})
	// The size follows the stage's
	store.onChange(() => { if (!popup.hidden) refresh() })
	addEventListener("resize", () => { if (!popup.hidden) refresh() })
}
