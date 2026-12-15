/// <reference path="../types/gamma-global.d.ts" />

import { store } from "./store.js"
import { stage } from "./stage.js"
import { startEditor, startResizing } from "./editor.js"
import { icon } from "./ui.js"
import { chooseProject, startExport } from "./export.js"

const $ = id => document.getElementById(id)
stage.start($("stage"))
startEditor($("panel"), $("dock"))
startResizing($("panel"))

const PLAY = `<path d="M7 4.500v15l12-7.500z"/>`, PAUSE = `<path d="M8 5v14M16 5v14"/>`
const button = (id, body, press, pressed = null) => {
	const b = $(id), show = () => {
		const { body: now, on } = pressed ? pressed() : { body, on: null }
		b.querySelector(".icon")?.remove()
		b.prepend(icon(now ?? body))
		if (on !== null) b.setAttribute("aria-pressed", on)
	}
	b.addEventListener("click", () => { press(); show() })
	show()
}
button("play", PLAY, () => { stage.playing = !stage.playing }, () => {
	$("play").title = stage.playing ? "Pause" : "Play"
	$("play").setAttribute("aria-label", $("play").title)
	return { body: stage.playing ? PAUSE : PLAY, on: null }
})
button("orbit", `<ellipse cx="12" cy="12" rx="9.500" ry="4"/><path d="M14 13.500l-2.500 2.400 2.500 2.300"/>`, () => { stage.orbiting = !stage.orbiting }, () => ({ on: stage.orbiting }))
button("view", `<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`, stage.resetView)
button("save", `<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M4 20h16"/>`, () => {})
startExport($("save"), $("export"))
button("open", `<path d="M3 7.500V18a1.500 1.500 0 0 0 1.500 1.500h15A1.500 1.500 0 0 0 21 18V9a1.500 1.500 0 0 0-1.500-1.500H12L10 5H4.500A1.500 1.500 0 0 0 3 6.500z"/>`, chooseProject)
button("undo", `<path d="M8 5L3.500 9.500 8 14"/><path d="M4 9.500h10a5.500 5.500 0 0 1 0 11h-3"/>`, store.undo)
button("redo", `<path d="M16 5l4.500 4.500L16 14"/><path d="M20 9.500H10a5.500 5.500 0 0 0 0 11h3"/>`, store.redo)
$("speed").addEventListener("change", () => { stage.speed = +$("speed").value })

addEventListener("keydown", e => {
	if (!(e.ctrlKey || e.metaKey) || e.altKey) return
	// Text boxes have their own
	if (e.target.matches?.("textarea, input[type=text]")) return
	const key = e.key.toLowerCase(), redo = key === "y" || key === "z" && e.shiftKey
	if (key !== "z" && !redo) return
	e.preventDefault()
	if (redo) store.redo()
	else store.undo()
})
document.body.classList.add("ready")
