# The IV Studio Guide (PDF)

`resources/guide/IV Studio Guide.pdf` is the guide the app ships and opens from Settings → About (**The guide (PDF)**)
and from the last card of every How it works tour (`learn:openGuide` in `src/main/index.js`). This folder is its source.

| File | What it is |
| --- | --- |
| `guide.html` | The words: cover, contents and every chapter, in order. Each chapter is a `<section class="chapter">`. |
| `guide.css` | IV Studio's look (ink, cream, red, Barlow Condensed / DM Sans / JetBrains Mono from `node_modules/@fontsource`) on A4 pages. |
| `paginate.js` | Lays the sections out on fixed A4 pages, keeps a heading with what follows it, splits step lists, fills in the contents page numbers and links, and puts the numbered markers on the screenshots. |
| `print.cjs` | Electron main script: loads the laid-out page in a hidden window and prints it with `webContents.printToPDF`. |
| `build.mjs` | Checks the source (no long dashes, every picture present), runs `print.cjs` and writes the PDF. |
| `shoot.mjs` | Takes the screenshots in `shots/` from a test copy of the built app, and writes `shots/markers.json`. |
| `shots/` | The screenshots (1440 × 900 JPEG) and the marker positions. |
| `art/` | The cover and chapter art, JPEG copies of `src/renderer/src/assets/eye.webp` and `assets/pages/*.webp`, plus `iv-mark.png`. |

## Rebuild it

```
npm.cmd run build                                   # only if you want fresh screenshots: shoot.mjs needs out/
node guide/shoot.mjs <scratch folder>               # optional: new screenshots (all, or a comma list of scene names)
node guide/build.mjs                                # writes resources/guide/IV Studio Guide.pdf
node guide/build.mjs --out somewhere.pdf            # or somewhere else
```

`build.mjs` prints the page count, the size and the first page of every chapter, and stops if a block is too tall for a
page. It warns when a screenshot marker the text refers to is missing or sits at the picture's edge (the control was off
screen): shoot that scene again, or give the step `class="nomark"` (a hollow number: "further down the page").

`shoot.mjs` launches the built app (`out/`) with Electron on CDP port 9354, on two scratch data folders inside the folder
you give (its path must contain "scratch"): IV_STUDIO_DATA and IV_STUDIO_USER_DATA point there, ComfyUI, Ollama and the
OpenAI-compatible writer point at the dead address http://127.0.0.1:9, and ComfyUI never autostarts. It seeds stand-in
work (ffmpeg test patterns, gradient pictures and sketches, an edit, two Finals, a film) and blurs any text that shows a
path under `C:\Users\`, `/home/` or `/Users/` before each picture. It closes the window with `Browser.close`. Nothing it
shows is a real render, and it never touches real data.

The Find LoRAs with AI pictures (`lora-finder`, `lora-finder-download`) come from a third copy: the prompt writer is an
OpenAI-compatible stand-in on 127.0.0.1 and this PC's LoRAs, Civitai and Hugging Face are stand-in results
(`IV_STUDIO_TEST_LORAFIND`), so nothing reaches a real writer, Civitai or Hugging Face. Download is opened only to show
its question, then Not now. Every How it works tour is marked seen (read from `tours.js`) so none opens by itself.

## For the next release

1. Change the edition line on the cover (`guide.html`, `.edition`) and the last paragraph of Getting help.
2. Update the chapters whose pages changed. Name buttons exactly as the app shows them; say where something is paid or
   needs the person's own account; never write a long dash (U+2014): `build.mjs` refuses one.
3. Shoot the changed scenes again, rebuild, and look at the pages.
4. The app copies the PDF to `<data>/guide/IV Studio Guide <version>.pdf` the first time it's opened for each version,
   so a new version number is what makes people see the new guide.
