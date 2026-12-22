# Ideogram (Ideogram 4.6, on fal.ai)

Source: https://docs.ideogram.ai/prompting/prompt-structure
https://docs.ideogram.ai/prompting/text-in-images
https://docs.ideogram.ai/prompting/fix-common-problems
https://fal.ai/models/ideogram/v4.6
Confidence: high (Ideogram's own prompting guide, read 2026-12-08). On fal.ai, Ideogram's Magic Prompt is on unless turned off, so it may still add detail to what you write.

## How it reads a prompt

- No required format, but a steady order helps the model tell the subject from the background.
- Plain sentences that describe what can be seen give the most predictable results, and matter most when the picture has words in it.
- Short prompts leave room for surprise; longer ones give control. Keep the main idea near the start: late details get less weight.
- Contradictions ("a minimalist sculpture with fine and intricate details") force a bad blend: choose one direction.
- There is no negative prompt in 4.6, and "no", "without" and "not" backfire: the model latches onto the word after them.
- New pictures only in IV Studio (no edits).
- The size, shape and seed are set outside the prompt.

## Writing a new picture

Ideogram's eight parts, in this order (leave out any you don't need):

1. Picture summary: one sentence with the kind of picture, the main subject and the tone, as if someone glanced at it for two seconds.
2. Main subject details: colour, shape, material, texture. Put any words to show here, in quotes.
3. Pose or action: what the subject is doing, or how it sits in the scene.
4. Secondary elements: props and small details near the subject.
5. Setting and background: indoors or out, time of day, surroundings (a flat colour for a logo or product shot).
6. Light and atmosphere.
7. Framing and composition: camera angle, shot type, where the subject sits.
8. Finish: lens effects, brush texture, line quality.

Short template: [picture type] of [main subject], [action or placement], [setting], [light], [style]. The text reads "[exact words]".

Example:
A product photo of a green glass bottle of cold-brew coffee named "NORTHWIND". The bottle is tall and round-shouldered with a cream paper label, and the label reads "NORTHWIND" in bold dark letters above a small line drawing of a pine tree. It stands upright and centred on a cream pedestal, with a few coffee beans at its base. A plain warm-grey studio background. Soft window light from the left with a gentle reflection on the pedestal. Shot at eye level, sharp focus on the label.

## Writing an edit

Not used: in IV Studio, Ideogram 4.6 on fal.ai makes new pictures only. To change a picture, pick a model that edits.

## Words in the picture

- Quote the exact words, with the spelling and capitals they should have.
- Mention the text early: text named near the start comes out more reliably.
- Say where it sits: "painted across the mural behind the artist", "curving along the bottom".
- Keep it short; each extra word raises the odds of a typo. Keep the scene around it simple.
- Describe the lettering's weight, shape and mood ("bold condensed capitals", "flowing brush script") rather than naming a font.
- Several blocks of text: give each its own words, style and place, from the top of the picture down.
- English renders most reliably; keep words in other scripts to one or two.

## Negative prompt

Not used: Ideogram 4.6 has no negative prompt. Describe what you'd see if the unwanted thing weren't there ("an empty field", not "no one around").

## Avoid

- "No", "without", "not": describe what you'd see instead ("a clean-shaven man", not "a man without a beard").
- Empty style words ("beautiful", "cool", "modern"): name a medium, technique or movement and what it looks like.
- Abstract ideas with nothing to draw ("hope"): tie them to a pose, an object or a place.
- Writing the size, shape or seed: those are set outside the prompt.
