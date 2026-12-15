/// <reference path="../types/gamma-global.d.ts" />

// Images of the player's own, in place of the flat noise. They're too big for localStorage, so the one in
// use is kept with the Cache API

import { makeImageNoise } from "./surface.js"

// Each opened since the page was, by id, so undo can go back to any
const opened = new Map()
/** The image of this id, if it's been opened: { id, name, blob, noise (for makeSurface()), inverted (the same, its dark and light swapped, once it's been made) } */
export const imageOf = id => opened.get(id) ?? null

const decode = async (blob, invert = false) => {
	// An element rather than createImageBitmap(), which can't take SVGs
	const img = new Image(), url = URL.createObjectURL(blob)
	try {
		img.src = url
		await img.decode()
		return makeImageNoise(img, img.naturalWidth || 1024, img.naturalHeight || 1024, invert)
	} finally { URL.revokeObjectURL(url) }
}
const open = async (id, name, blob) => {
	const image = { id, name, blob, noise: await decode(blob), inverted: null }
	opened.set(id, image)
	return image
}
/** Opens an image file. Fails if it isn't one the browser can show */
export const openImage = file => open(`${Date.now().toString(36)}-${floor(random() * 1e9).toString(36)}`, file.name, file)

const inverting = new Map()
/** Makes an image's noise with its dark and light swapped (image.inverted), if it isn't yet */
export const invertImage = async image => {
	if (!inverting.has(image)) inverting.set(image, decode(image.blob, true).then(noise => { image.inverted = noise }))
	await inverting.get(image)
}

// The kept one is a response in a cache of the Cache API, saying its id and name in headers
const CACHE = "star-editor", KEPT = "kept-image"
// Where it was kept before
try { indexedDB.deleteDatabase("star-editor") } catch {}

let kept = null
/** Keeps the image of this id for the next visit, in place of the last one kept, or none if it's null */
export const keepImage = async id => {
	if (id === kept) return
	kept = id
	const image = imageOf(id)
	try {
		const cache = await caches.open(CACHE)
		if (!image) return void await cache.delete(KEPT)
		const headers = { "content-type": image.blob.type || "application/octet-stream", "x-id": id, "x-name": encodeURIComponent(image.name) }
		await cache.put(KEPT, new Response(image.blob, { headers }))
	} catch {}
}
/** Opens the image kept on the last visit, if it's the one of this id, or resolves to null */
export const reopenImage = async id => {
	try {
		const saved = await (await caches.open(CACHE)).match(KEPT)
		if (saved?.headers.get("x-id") !== id) return null
		kept = id
		return await open(id, decodeURIComponent(saved.headers.get("x-name") ?? ""), await saved.blob())
	} catch { return null }
}
