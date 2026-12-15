/// <reference path="../types/gamma-global.d.ts" />

// The editor's controls. Each is { el, refresh() }, refresh() showing what it edits as it is now

import { fromHex, toHex, toLongHex } from "./format.js"

/** An element: props are its properties, or for names with a - (or class, or style), attributes, on... being listeners */
export const h = (tag, props = {}, ...children) => {
	const el = document.createElement(tag)
	for (const [key, v] of Object.entries(props)) {
		if (v === undefined) continue
		if (key.startsWith("on")) el.addEventListener(key.slice(2), v)
		else if (key === "class" || key === "style" || key.includes("-")) el.setAttribute(key, v)
		else el[key] = v
	}
	el.append(...children.flat(Infinity).filter(child => child != null))
	return el
}
/** An icon, from what's in its 24 by 24 SVG */
export const icon = body => {
	const el = h("span", { class: "icon", "aria-hidden": "true" })
	el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
	return el
}
const RESET = `<path d="M4 4v6h6"/><path d="M4.5 10a8 8 0 1 1-.4 4"/>`

/** Calls cb(x, y, event, whether it's the start) with where a pointer dragging from el is in it, 0 to 1, from its bottom left */
export const onDrag = (el, cb) => {
	let id = null
	const at = (e, first) => {
		const { left, bottom, width, height } = el.getBoundingClientRect()
		cb((e.clientX - left) / width, (bottom - e.clientY) / height, e, first)
	}
	el.style.touchAction = "none"
	el.addEventListener("pointerdown", e => {
		if (e.button || id !== null) return
		id = e.pointerId
		el.setPointerCapture(id)
		at(e, true)
	})
	el.addEventListener("pointermove", e => { if (e.pointerId === id) at(e, false) })
	for (const type of ["pointerup", "pointercancel"]) el.addEventListener(type, e => { if (e.pointerId === id) id = null })
}

export const section = (title, hint, ...widgets) => {
	const list = widgets.flat()
	return {
		el: h("section", { class: "section" }, title && h("h3", {}, title), hint && h("p", { class: "hint" }, hint), list.map(w => w.el)),
		refresh: () => list.forEach(w => w.refresh()),
	}
}
export const fixed = el => ({ el, refresh() {} })

// A row's label, with its reset button if it can have one: edited() is whether it shows,
// and idle() whether what it's for does nothing for now
const labelled = ({ label, hint, edited, reset, idle }) => {
	const button = reset && h("button", { class: "reset", type: "button", title: "Back to what the recipe makes", "aria-label": `Reset ${label}`, onclick: reset }, icon(RESET))
	return {
		el: h("div", { class: "label", title: hint }, h("span", {}, label), button),
		refresh: row => {
			const on = !!edited?.()
			row.classList.toggle("edited", on)
			row.classList.toggle("idle", !!idle?.())
			if (button) button.disabled = !on
		},
	}
}

/** A slider from lo to hi, with a box to type in. from is where its fill starts, curve(0 to 1) and uncurve() bend it */
export const slider = ({ lo, hi, step, from = lo, curve = null, uncurve, get, set, show = v => `${v}`, ...rest }) => {
	const name = labelled(rest), toK = v => curve ? uncurve((v - lo) / (hi - lo)) : (v - lo) / (hi - lo)
	const range = h("input", { type: "range", min: curve ? 0 : lo, max: curve ? 1 : hi, step: curve ? .002 : step, "aria-label": rest.label, oninput: () => {
		const v = +range.value
		set(curve ? lo + curve(v) * (hi - lo) : v)
	} })
	const box = h("input", { class: "number", type: "text", inputMode: "decimal", spellcheck: false, "aria-label": `${rest.label}, as a number`,
		onchange: () => {
			const v = Number(box.value.trim().replace(",", "."))
			if (box.value.trim() && Number.isFinite(v)) set(v, true)
			refresh(true)
		},
		onkeydown: e => { if (e.key === "Enter") box.blur() },
	})
	const el = h("div", { class: "row" }, name.el, range, box)
	const refresh = (force = false) => {
		const v = get(), k = clamp(toK(v), 0, 1), start = clamp(toK(from), 0, 1)
		range.value = curve ? k : v
		range.style.setProperty("--from", `${min(k, start) * 100}%`)
		range.style.setProperty("--to", `${max(k, start) * 100}%`)
		if (force || document.activeElement !== box) box.value = show(v)
		name.refresh(el)
	}
	return { el, refresh: () => refresh() }
}

/** Buttons to choose one of options, { value, label, title } */
export const choice = ({ label, hint, options, get, set, enabled = () => true, big = false }) => {
	const buttons = options.map(o => h("button", { type: "button", title: o.title, "aria-label": o.title, onclick: () => set(o.value) }, o.label))
	const el = h("div", { class: "row choice" + (big ? " tall" : "") }, h("div", { class: "label", title: hint }, label), h("div", { class: "segments", role: "group", "aria-label": label }, buttons))
	return { el, refresh: () => {
		const v = get(), on = enabled()
		buttons.forEach((b, i) => {
			b.setAttribute("aria-pressed", options[i].value === v)
			b.disabled = !on
		})
	} }
}
/** A switch. With reset (and edited() and idle(), as a slider's), its label has a reset button, as a slider's does */
export const toggle = ({ label, hint, get, set, ...rest }) => {
	const box = h("input", { type: "checkbox", class: "switch", "aria-label": label, onchange: () => set(box.checked) })
	if (!rest.reset) return { el: h("label", { class: "row toggle", title: hint }, h("span", { class: "label" }, label), box), refresh: () => { box.checked = get() } }
	const name = labelled({ label, hint, ...rest }), el = h("div", { class: "row toggle" }, name.el, box)
	return { el, refresh: () => {
		box.checked = get()
		name.refresh(el)
	} }
}

const toHSV = ({ x, y, z }) => {
	const v = max(x, y, z), d = v - min(x, y, z)
	const hue = !d ? null : v === x ? ((y - z) / d + 6) % 6 : v === y ? (z - x) / d + 2 : (x - y) / d + 4
	return { h: hue === null ? null : hue / 6, s: v ? d / v : 0, v }
}
const fromHSV = ({ h, s, v }) => {
	const part = n => { const k = (n + h * 6) % 6; return v - v * s * max(0, min(k, 4 - k, 1)) }
	return { x: part(5), y: part(3), z: part(1) }
}
/** A color picker: an area for how strong and bright it is, its hue, its hex code, and swatches() to choose from */
export const picker = ({ get, set, swatches = () => [] }) => {
	let hsv = { h: 0, s: 0, v: 1 }, shown = ""
	const choose = change => {
		Object.assign(hsv, change)
		const c = fromHSV(hsv)
		shown = toLongHex(c)
		paint()
		set(c)
	}
	const knob = h("div", { class: "knob" })
	const area = h("div", { class: "area", tabIndex: 0, role: "application", "aria-label": "Strength and brightness: use the arrow keys", onkeydown: e => {
		const by = e.shiftKey ? .1 : .01, dx = { ArrowLeft: -by, ArrowRight: by }[e.key] ?? 0, dy = { ArrowDown: -by, ArrowUp: by }[e.key] ?? 0
		if (!dx && !dy) return
		e.preventDefault()
		choose({ s: clamp(hsv.s + dx, 0, 1), v: clamp(hsv.v + dy, 0, 1) })
	} }, knob)
	onDrag(area, (x, y) => choose({ s: clamp(x, 0, 1), v: clamp(y, 0, 1) }))
	const hue = h("input", { type: "range", class: "hue", min: 0, max: 1, step: .001, "aria-label": "Hue", oninput: () => choose({ h: +hue.value }) })
	const chip = h("span", { class: "chip" })
	const hex = h("input", { class: "hex", type: "text", spellcheck: false, maxLength: 7, "aria-label": "Hex code", oninput: () => {
		const c = fromHex(hex.value)
		hex.classList.toggle("wrong", !c)
		if (c) set(c)
	}, onblur: () => { hex.classList.remove("wrong"); hex.value = toHex(get()) }, onkeydown: e => { if (e.key === "Enter") hex.blur() } })
	const row = h("div", { class: "swatches" })
	const paint = () => {
		area.style.setProperty("--hue", `hsl(${hsv.h * 360} 100% 50%)`)
		knob.style.left = `${hsv.s * 100}%`; knob.style.bottom = `${hsv.v * 100}%`
		knob.style.background = chip.style.background = toLongHex(fromHSV(hsv))
		hue.value = hsv.h
		if (document.activeElement !== hex) hex.value = toHex(fromHSV(hsv))
	}
	let drawn = ""
	const refresh = () => {
		const c = get(), now = toLongHex(c)
		// Grays have no hue, and black no strength: they keep what they had
		if (now !== shown) {
			const next = toHSV(c)
			hsv = { h: next.h ?? hsv.h, s: next.v ? next.s : hsv.s, v: next.v }
			shown = now
		}
		paint()
		const list = swatches(), key = list.join()
		if (key !== drawn) {
			drawn = key
			row.replaceChildren(...list.map(s => h("button", { type: "button", class: "swatch", style: `background: ${s}`, title: s, "aria-label": `Use ${s}`, onclick: () => set(fromHex(s)) })))
		}
	}
	return { el: h("div", { class: "picker" }, area, hue, h("div", { class: "picker-foot" }, chip, hex, row)), refresh }
}
/** A color's row, which opens a picker under it */
export const color = ({ get, set, swatches, ...rest }) => {
	const name = labelled(rest), inner = picker({ get, set, swatches })
	const chip = h("span", { class: "chip" }), code = h("span", { class: "code" })
	const open = h("button", { type: "button", class: "color-open", "aria-expanded": "false", "aria-label": `Choose ${rest.label}`, onclick: () => {
		const on = inner.el.hidden
		// One at a time
		if (on) for (const other of document.querySelectorAll(".color-open[aria-expanded=true]")) other.click()
		inner.el.hidden = !on
		open.setAttribute("aria-expanded", on)
		if (on) inner.refresh()
	} }, chip, code)
	inner.el.hidden = true
	const row = h("div", { class: "row" }, name.el, open)
	return { el: h("div", {}, row, inner.el), refresh: () => {
		const c = get()
		chip.style.background = toLongHex(c)
		code.textContent = toHex(c)
		name.refresh(row)
		if (!inner.el.hidden) inner.refresh()
	} }
}

/** A dial to turn: get() and set() are degrees anticlockwise from the right. line: whether it's a line right across */
export const dial = ({ label, hint, get, set, line = false }) => {
	const hand = h("div", { class: "hand" + (line ? " line" : "") })
	const face = h("div", { class: "dial", "aria-hidden": "true" }, hand)
	onDrag(face, (x, y) => set(atan2(y - .5, x - .5) * 180 / PI))
	return { el: h("div", { class: "visual dial-box", title: hint }, face, h("p", { class: "hint" }, label)), refresh: () => { hand.style.transform = `rotate(${-get()}deg)` } }
}

/** A text box for code, checked as it's typed in: read(text) applies it, or throws what's wrong, write() is the text now */
export const codeBox = ({ label, write, read, rows = 0, paint = null }) => {
	const back = h("pre", { "aria-hidden": "true" }), status = h("div", { class: "status", role: "status" })
	const area = h("textarea", { spellcheck: false, rows: rows || 1, autocapitalize: "off", "aria-label": label, oninput: () => {
		let error = null
		try { read(area.value) } catch (e) { error = e.message }
		say(error)
		draw()
	}, onscroll: () => { back.scrollTop = area.scrollTop }, onblur: () => {
		if (!area.classList.contains("wrong")) show()
	}, onkeydown: e => {
		// On one line, Enter finishes
		if (!rows && e.key === "Enter") { e.preventDefault(); area.blur() }
	} })
	const el = h("div", { class: "code-box" + (rows ? "" : " one") }, h("div", { class: "code-layers" }, back, area), status)
	const say = error => {
		area.classList.toggle("wrong", !!error)
		status.textContent = error ?? ""
	}
	const draw = () => {
		if (paint) back.replaceChildren(...paint(area.value), "\n")
		else back.textContent = area.value + "\n"
		if (!rows) area.style.height = "auto", area.style.height = `${area.scrollHeight}px`
		back.scrollTop = area.scrollTop
	}
	// It takes more lines when it's narrower
	let width = 0
	if (!rows) new ResizeObserver(() => {
		if (area.clientWidth === width) return
		width = area.clientWidth
		draw()
	}).observe(area)
	// And as its font comes in
	if (!rows) document.fonts.addEventListener("loadingdone", () => draw())
	const show = () => {
		const text = write()
		say(null)
		if (text !== area.value) area.value = text
		draw()
	}
	// typing: whether the change came from here, when what's typed stays as it is
	return { el, area, refresh: (typing = false) => { if (!typing) show() } }
}

/** Copies text, returning whether it could */
export const copyText = async text => {
	try {
		await navigator.clipboard.writeText(text)
		return true
	} catch {
		// Not on a secure page
		const area = h("textarea", { value: text, style: "position: fixed; opacity: 0" })
		document.body.append(area)
		area.select()
		const done = document.execCommand("copy")
		area.remove()
		return done
	}
}
