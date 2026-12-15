# Star editor

Makes up stars, planets and black holes with one shader, and edits how they look, in the browser.

It's to be at [star-shader.picfunk.art](https://star-shader.picfunk.art), with its source at
[BlobTheKat/star-shader](https://github.com/BlobTheKat/star-shader).

## Running

There's nothing to build or install, but it has to be served, as it's made of ES modules:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. It needs WebGL2.

## Recipes

The Generate part of the panel makes a look up from a recipe on one line, which is also kept in the page's address:

```
gas//*42 #e52 { level: 0.12, ringColor: "#fc8" }
```

- `gas`: the category.
- `//`: its modifiers, each doubled for more of it: `+` `-` contrast, `>` `<` spin, `=` `|` stretch, `&` `^` detail,
  `/` a ring, `\` a hot ring, and clouds that are `.` white, `,` tinted, `:` dark or `;` black, or `!` for none.
- `*42`: the seed. `*` alone, or nothing, is seed 0.
- `#e52`: the color, as `#rgb` or `#rrggbb`. White if it's left out.
- `{ ... }`: JSON5 of the fields that are different from what the rest makes up.

The JSON5 panel shows all the fields, the recipe, the fields packed into whole numbers, or the background's
settings, and applies each as it's typed in. A field taken out goes back to what the recipe makes.

## 3D noise

A ball's pattern is cut out of a repeating cube of noise, at the points of its surface, so it goes all the way
round without a seam, and spinning turns the ball in it. "Use 3D noise" under Pattern turns that off, for
flat noise that moves across the ball and is mirrored on its far side. It's a setting of the editor's, saved
with the rest, rather than a field, so it isn't in recipes or the JSON5. In code, it's `makeSurface()`'s third
argument.

With it off, an image can be uploaded to use in place of the flat noise. Only how bright it is counts: its dark
parts get the darker shades, and its bright parts the lighter ones (or the other way round, with "Invert"), evened out to be about as strong as the noise.
Clouds and rings still use the noise. Uploading one sets Detail, Stretch and where it is so all of it shows ("Fit" does
that again): across the near side, or around the whole ball for maps twice as wide as tall. It repeats, so one whose
edges don't meet has a seam. The image stays in the browser, so it isn't part of a recipe or its link. In code, it's
`makeSurface()`'s last argument, from `makeImageNoise()`.

## Exporting

The download button in the stage's bar exports what's on the stage, drawn again offscreen at 1 to 4 times its
size, or with "Fit to the star", only as big as the star with its glow and ring. Ctrl+S exports again with the
same settings, which are kept. Its progress shows in toasts, and a GIF or video can be cancelled by clicking its toast.

- PNG, JPEG or WebP. PNG and WebP can leave the background out. A browser that can't make WebP gives a PNG.
- GIF, with [gif.js](https://github.com/jnordberg/gif.js), and video, with WebCodecs (VP9, AV1 or VP8, the first
  the browser can encode) in WebM, by [webm-muxer](https://github.com/Vanilagy/webm-muxer): as long and at the frame
  rate chosen, as time passes on the stage, whether it's paused or not. Without WebCodecs, the browser records the
  frames as they're drawn, in whatever format it can, which takes as long as the video.
- A [Picfunk](https://picfunk.art) project (`.ppf`): the star's own shader as GLSL to edit, with the noise, the image
  if there is one, and the background, as images. The background is a still picture there, and the star keeps going
  as on the stage. The shader starts with a comment holding the recipe, then defines every field as it's drawn
  (`#define SHARP_LINE 1.`, colors as `vec3`s), which parts it uses (`#define RING`), and the view.

The folder button (Ctrl+O), or dropping a `.ppf` on the page, opens such a project again. Its export also holds the
editor's own state in a named field Picfunk ignores, with the original image after the file's images. Picfunk drops
both when it saves, so a project saved there is read from its code instead: the recipe from that first comment, and
each field from its `#define`, which wins over the recipe, so an edit made in Picfunk carries over.

## Layout

- `fonts/`: the page's fonts, `ubuntu/` (Ubuntu Regular and Bold) and `mono/` (for code, Picfunk's `anka-bold.ttf`, from
  Anka/Coder Bold), each with its license, and MTSDF atlases of Ubuntu Regular and Anka/Coder Regular for Gamma's
  text, not used by the page yet, with `icons/`, whose `names.json` has each icon's character. `raw/make-fonts.py` builds the atlases from those fonts and the SVGs in `raw/icons/`, and
  says what it needs.
- `icon.png`: the tab's icon, `bh>*2 #7fa8ff`. `og.png`: the picture for link previews, `gas//*42 #e52`, exported
  at 2× and cropped to 1200 × 630.
- `src/surface.js`: the shader, its fields and how they're packed. `drawStarSurface()` draws a star.
- `src/gen.js`: the categories and modifiers. `generateLook()` makes a look up.
- `src/format.js`: recipes and looks to and from text.
- `src/sky.js`: the background. Each star is a dot, and nebulae are many soft puffs.
- `src/images.js`: uploaded images, and keeping the one in use between visits.
- `src/store.js`: what's being edited, undo, and saving it. `src/stage.js`: drawing it.
- `src/editor.js`: the panel and the JSON5. `src/ui.js`: their controls.
- `src/export.js`: exporting, and its toasts. `src/picfunk.js`: Picfunk projects.
- `src/saved.js`: settings kept between visits, a localStorage key each (`star-editor.recipe`, ...). `src/images.js`:
  images in place of the noise, the one in use kept with the Cache API.
- `vendor/`: [Gamma](https://github.com/project-locus/gamma)'s WebGL2 build (its license is in
  `gamma.LICENSE.md`), tinyjson5's `parse()`, and gif.js and webm-muxer, from Picfunk (each with its license), which
  are only loaded to export. `types/`: Gamma's type definitions, for editors.

To draw one elsewhere, load Gamma, then:

```js
const { category, modifiers, color, seed, overrides } = parseRecipe("gas//*42 #e52")
const surface = makeSurface(color, { ...generateLook(category, modifiers, color, seed), ...overrides })
// Each frame, with a radius of r at (x, y)
drawStarSurface(ctx, x, y, r, surface, t)
```

## Fonts

An atlas's alpha is a distance, not an opacity, so it has to be decoded without premultiplying by it. With Gamma's
`font` extension:

```js
const loadFont = async dir => {
	const image = await createImageBitmap(await (await fetch(dir + "atlas.png")).blob(),
		{ ...Gamma.bitmapOpts, premultiplyAlpha: "none", colorSpaceConversion: "none" })
	return Font().chlumsky(dir, Texture.from(image, ANISOTROPY | SMOOTH, Formats.RGBA))
}
const text = await loadFont("fonts/ubuntu/"), mono = await loadFont("fonts/mono/"), icons = await loadFont("fonts/icons/")
```

Every weight comes out of the one atlas, by a text pass's `offset`, with some letter spacing to go with it. These
look like the font's own weights:

| Weight | Offset | Letter spacing |
| --- | --- | --- |
| Ubuntu Light | -.0145 | -.01 |
| Ubuntu Regular | 0 | 0 |
| Ubuntu Medium | .0145 | .011 |
| Ubuntu Bold | .03 | .025 |
| Anka/Coder Bold | .0145 | 0, to stay monospaced |

The atlases hold distances up to .1875 either side of edges, so `offset` and `spread` together should stay under
about .17, which leaves bold text room for an outline or a glow.
