/// <reference path="../types/gamma-global.d.ts" />

// Draws the star over its background, turned by dragging it and zoomed by scrolling, and small pictures of
// each category for the editor

import { drawStarSurface, makeSurface } from "./surface.js"
import { CATEGORIES, generateLook } from "./gen.js"
import { Sky } from "./sky.js"
import { store } from "./store.js"

const MIN_ZOOM = .2, MAX_ZOOM = 12
// How much of the stage the star's fitted to, and how much of what's above and below it has to fit, in radii:
// rings are mostly wider than tall
const FIT = .9, MOST_TALL = 2.3
// How fast it follows its size and zoom, and how fast it goes round by itself, in radians a second
const FOLLOW = 9, ORBIT = .25
// How it's first seen, a little from above, so a ring opens out
const START_PITCH = .22

// Rotations from the view to the star's own space, by columns, as drawStarSurface() takes them
const turned = angle => ({ a: 1, b: 0, c: 0, d: 0, e: cos(angle), f: sin(angle), g: 0, h: -sin(angle), i: cos(angle) })
// Turns what's seen by angle around (x, y, 0), a unit vector in the view: m is multiplied by the opposite
const turnBy = (m, x, y, angle) => {
	const c = cos(angle), s = -sin(angle), k = 1 - c
	const X = [c + x * x * k, x * y * k, -y * s], Y = [x * y * k, c + y * y * k, x * s], Z = [y * s, -x * s, c]
	const by = ([x, y, z]) => [m.a * x + m.d * y + m.g * z, m.b * x + m.e * y + m.h * z, m.c * x + m.f * y + m.i * z]
	let [a, b, e] = by(X), [p, q, r] = by(Y)
	// Kept square, as rounding adds up
	const l = hypot(a, b, e); a /= l; b /= l; e /= l
	const d = a * p + b * q + e * r; p -= a * d; q -= b * d; r -= e * d
	const n = hypot(p, q, r); p /= n; q /= n; r /= n
	m.a = a; m.b = b; m.c = e; m.d = p; m.e = q; m.f = r
	m.g = b * r - e * q; m.h = e * p - a * r; m.i = a * q - b * p
}

class Stage {
	playing = !matchMedia("(prefers-reduced-motion: reduce)").matches
	orbiting = false
	/** How many times as fast as it really goes time passes */
	speed = 1
	#time = 0
	#zoom = 1
	#r = 0
	#turn = turned(START_PITCH)
	#look = { x: 0, y: 0 } // how far it's been turned, for the background
	#sky = new Sky()
	#pointers = new Map()
	#pictures = null // { canvases, done }

	start(box) {
		box.prepend(canvas)
		this.#sky.set(store.sky)
		store.onChange(() => this.#sky.set(store.sky))
		canvas.addEventListener("pointerdown", e => {
			if (e.button) return
			canvas.setPointerCapture(e.pointerId)
			this.#pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
		})
		canvas.addEventListener("pointermove", this.#move)
		for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, e => this.#pointers.delete(e.pointerId))
		canvas.addEventListener("wheel", e => {
			e.preventDefault()
			this.zoomBy(exp(-e.deltaY * (e.deltaMode ? .05 : .0015)))
		}, { passive: false })
		canvas.addEventListener("dblclick", this.resetView)
		loop(this.#frame)
	}
	#move = e => {
		const p = this.#pointers.get(e.pointerId)
		if (!p) return
		const dx = e.clientX - p.x, dy = p.y - e.clientY, others = [...this.#pointers.values()].filter(o => o !== p)
		if (others.length) {
			// Pinching
			const [o] = others
			this.zoomBy(hypot(e.clientX - o.x, e.clientY - o.y) / max(hypot(p.x - o.x, p.y - o.y), 1))
		} else this.#rotate(dx / max(this.#r, 60), dy / max(this.#r, 60))
		p.x = e.clientX; p.y = e.clientY
	}
	// Moves its near side by (x, y), in radians
	#rotate(x, y) {
		const angle = hypot(x, y)
		if (!angle) return
		turnBy(this.#turn, y / angle, -x / angle, angle)
		this.#look.x -= x; this.#look.y -= y
	}
	zoomBy(k) { this.#zoom = clamp(this.#zoom * k, MIN_ZOOM, MAX_ZOOM) }
	resetView = () => {
		this.#zoom = 1
		this.#turn = turned(START_PITCH)
		this.#look.x = this.#look.y = 0
	}
	/**
	 * What's on the stage: its size in CSS pixels (w, h), the star's radius in them (r), the time, its turn
	 * (as drawStarSurface() takes it), and how far the background's moved (ox, oy)
	 */
	get view() {
		const box = canvas.getBoundingClientRect()
		return { w: box.width, h: box.height, r: this.#r, time: this.#time, turn: { ...this.#turn }, ox: this.#look.x * .25, oy: this.#look.y * .25 }
	}
	/** Turns it as turn has it (as view does), and sets the time, leaving either as it is if it's null */
	restore(turn, time) {
		if (turn) this.#turn = { ...turn }
		if (Number.isFinite(time)) this.#time = time
	}
	/**
	 * Draws over all of c, which is reset to view.w by view.h: the background, unless sky is false, and the
	 * star in its middle, unless star is false, as view (like stage.view) says, at a time of its own
	 */
	drawScene(c, view, time, sky = true, star = true) {
		const { w, h } = view
		c.reset(1 / w, 0, 0, 1 / h, 0, 0)
		if (sky) this.#sky.draw(c, w, h, time, view.ox, view.oy)
		else c.clear(0, 0, 0, 0)
		if (star) drawStarSurface(c.sub(), w / 2, h / 2, view.r, store.surface, time, view.turn)
	}
	/** Draws each category, with the recipe's color, modifiers and seed, into canvases ({ category: 2D canvas }) */
	drawPictures(canvases) { this.#pictures = canvases }

	#paintPictures() {
		const all = Object.entries(this.#pictures), { color, modifiers, seed } = store.recipe
		const image = store.noise3D ? null : store.imageNoise
		const size = all[0][1].width, across = floor(canvas.width / size), down = floor(canvas.height / size)
		if (!across || !down) return
		this.#pictures = null
		// As many at a time as fit on the canvas, copied from it before the frame's drawn over them
		for (let from = 0; from < all.length; from += across * down) {
			const some = all.slice(from, from + across * down)
			ctx.reset()
			ctx.clear(0, 0, 0, 0)
			some.forEach(([category], i) => {
				const surface = makeSurface(color, { ...generateLook(category, modifiers, color, seed), ...image?.fit }, store.noise3D, image)
				// Each cut off at its own edges
				ctx.setViewport(i % across * size, canvas.height - (floor(i / across) + 1) * size, size, size)
				drawStarSurface(ctx, .5, .5, .47 / clamp(surface.seen, 1.12, 3.4), surface, 0, turned(START_PITCH))
			})
			ctx.setViewport()
			flush()
			some.forEach(([, to], i) => {
				const c = to.getContext("2d")
				c.clearRect(0, 0, size, size)
				c.drawImage(canvas, i % across * size, floor(i / across) * size, size, size, 0, 0, size, size)
			})
		}
	}
	#frame = () => {
		const box = canvas.getBoundingClientRect(), w = box.width, h = box.height
		if (!w || !h) return
		const width = max(1, round(w * devicePixelRatio)), height = max(1, round(h * devicePixelRatio))
		if (width !== canvas.width || height !== canvas.height) setSize(width, height)
		if (this.#pictures) this.#paintPictures()

		if (this.playing) this.#time += dt * this.speed
		if (this.orbiting && !this.#pointers.size) this.#rotate(ORBIT * dt, 0)
		const { surface } = store, target = min(w / surface.seen, h / min(surface.seen, MOST_TALL)) / 2 * FIT * this.#zoom
		this.#r = this.#r ? this.#r + (target - this.#r) * (1 - exp(-FOLLOW * dt)) : target

		this.drawScene(ctx, { w, h, r: this.#r, turn: this.#turn, ox: this.#look.x * .25, oy: this.#look.y * .25 }, this.#time)
	}
}
export const stage = new Stage()
export const CATEGORY_NAMES = Object.keys(CATEGORIES)
