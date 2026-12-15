/// <reference path="../types/gamma-global.d.ts" />

// Settings kept between visits in localStorage, a key each, named "<group>.<name>" and holding its value as JSON

/** The kept settings of a group that are among names, by name. Moves the group's settings out of the one key they
 * were all kept in before, named after it */
export const loadSaved = (group, names) => {
	const out = {}
	try {
		const old = localStorage.getItem(group)
		if (old !== null) {
			localStorage.removeItem(group)
			keepSaved(group, JSON.parse(old))
		}
	} catch {}
	for (const name of names) {
		try {
			const text = localStorage.getItem(`${group}.${name}`)
			if (text !== null) out[name] = JSON.parse(text)
		} catch {}
	}
	return out
}
/** Keeps settings of a group, by name, writing only those that changed */
export const keepSaved = (group, values) => {
	for (const name in values) {
		try {
			const key = `${group}.${name}`, text = JSON.stringify(values[name])
			if (text === undefined) localStorage.removeItem(key)
			else if (localStorage.getItem(key) !== text) localStorage.setItem(key, text)
		} catch {}
	}
}
