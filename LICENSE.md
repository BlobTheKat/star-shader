# Star editor license

Copyright (c) 2026 Matthew Reiner

This repository is made of three parts, each under its own terms below. Third-party files keep their own licenses (see "Third-party files" at the end).

## Part A: the site and what you export

### A1. Using the site

Anyone may use the Star editor, at https://star-shader.picfunk.art or anywhere else it is hosted, for any purpose, commercial or not, free of charge and without having to ask.

### A2. Exported media is yours

Everything you make and export with the editor belongs to you. That includes images (PNG, JPEG, WebP), GIFs, videos, recipes, and the images inside a Picfunk project (`.ppf`). The copyright holder claims no rights in it. You may use, sell, modify, and distribute it however you wish, with no attribution required.

The one exception is the shader code inside an exported Picfunk project (`.ppf`). That code is a copy of the Library (Part C), so if you redistribute the code itself, Part C applies to it. Images and video rendered by that code are still entirely yours under A2.

## Part B: the editor frontend (public domain)

The editor frontend is every file in this repository that is not part of the Library (Part C) and is not a third-party file. That covers `index.html`, `style.css`, `icon.png`, `og.png`, `raw/make-fonts.py`, `raw/icons/`, and these files in `src/`: `main.js`, `editor.js`, `ui.js`, `store.js`, `stage.js`, `sky.js`, `images.js`, `saved.js`, `export.js` and `picfunk.js`.

To the extent possible under law, the copyright holder has waived all copyright and related or neighboring rights to the editor frontend and dedicated it to the public domain worldwide. You may copy, modify, distribute, and use it, including for commercial purposes, without asking permission and without attribution.

Where such a dedication is not legally possible, the copyright holder grants everyone a perpetual, irrevocable, worldwide, royalty-free, unconditional license to do all of the above.

The editor frontend calls the Library and Gamma. Public domain status covers only the frontend's own code. Any copy of the Library or of Gamma that you distribute alongside it stays under that component's own license.

## Part C: the shader source code and star generation system

The "Library" in this part means the shader source code and star generation system: `src/surface.js`, `src/gen.js` and `src/format.js`, plus any shader code derived from them, including the GLSL in exported Picfunk projects.

The Library is licensed under the following terms:

---

# Gamma Library License 1.0

Copyright (c) 2026 Matthew Reiner

Permission is hereby granted, free of charge, to any person obtaining a copy of this software (the "Library") and associated documentation files, to use, reproduce, modify, prepare derivative works of, and embed the Library in larger works (including commercial products), subject to the following conditions:

1. No independent sale
	- You may not sell, license, or otherwise redistribute the Library, original or modified, for financial gain (such as rehosting with ads, or direct sale), as a standalone product or as the primary item of commercial value. Selling or redistributing a larger work that embeds the Library is permitted, provided the Library itself is not offered independently for purchase, and meets the requirements set out by the other clauses.

2. Preservation of this license and notices
	- Any distribution of the Library (source or minified), or of any modified version that contains parts of the Library, must include an intact copy of this license and retain all existing copyright, patent, trademark, and attribution notices.

3. Mandatory attribution
	- Any public distribution, public-facing documentation, marketing, or user interface of a product that includes or otherwise makes use of the Library (commercial or non‑commercial) must include a visible acknowledgment of the Library, in a reasonably chosen place such that a visitor or user with no prior knowledge of the product would be able to find the Library's repository at https://github.com/BlobTheKat/star-shader without external guidance if they wished.

Termination: Any breach of the terms of this license terminates the rights granted herein with respect to the breaching party. Rights can be reinstated if the breach is cured within thirty (30) days after receiving written notice of the breach.

Disclaimer of warranty: THE LIBRARY IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT.

Limitation of liability: IN NO EVENT SHALL THE COPYRIGHT HOLDERS OR CONTRIBUTORS BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF, OR IN CONNECTION WITH THE LIBRARY OR THE USE OR OTHER DEALINGS IN THE LIBRARY.

If you want to request additional right, contact the copyright holder at **legal@blobk.at**

---

## Third-party files

None of the parts above apply to these files. Each one stays under its own license:

- `vendor/gamma-webgl2.min.js` and `types/`: [Gamma](https://github.com/project-locus/gamma), under `vendor/gamma.LICENSE.md`.
- `vendor/gif.js` and `vendor/gif.worker.js`: gif.js, under `vendor/gif.LICENSE.md`.
- `vendor/webm-muxer.js`: webm-muxer, under `vendor/webm-muxer.LICENSE.md`.
- `vendor/tinyjson5.min.js`: tinyjson5, under its own license.
- `fonts/`: each font under the license in its own directory. The generated atlases are derived from those fonts and follow their licenses.

## No warranty (Parts A and B)

THE SITE AND THE EDITOR FRONTEND ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY ARISING FROM THEIR USE.