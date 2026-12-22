# Seedream (ByteDance Seedream 5.5)

Source: https://docs.byteplus.com/en/docs/ModelArk/1829186 (BytePlus Seedream prompt guide, written for Seedream 4.0 and 4.5)
https://seed.bytedance.com/en/seedream5_5
https://fal.ai/models/bytedance/seedream/v5.5/text-to-image and https://fal.ai/models/bytedance/seedream/v5.5/edit
Confidence: medium. ByteDance has published no prompt guide for 5.5 itself; the rules below are BytePlus's guide for 4.0 and 4.5, which 5.5 builds on.

## How it reads a prompt

- Coherent natural language: the subject, what it's doing and where. Add style, colour, light and composition when the look matters.
- It understands prompts well, so concise and precise beats stacking showy words. Detail is for control, not decoration.
- Say what the picture is for and what kind of picture it is: a logo, a poster, an infographic, a product shot.
- Strong at dense layouts (a full desk, a fridge shelf by shelf), diagrams, formulas and infographics: use the exact technical words and say the format and layout.
- Takes up to 10 reference pictures in IV Studio.
- There is no negative prompt; describe what is there.
- The size, shape and seed are set outside the prompt.

## Writing a new picture

1. One opening sentence with the kind of picture, the subject and the action.
2. Then the setting, then the details that matter, in the order you'd see them (for a busy scene, go region by region: "Top shelf: ... Middle shelf: ...").
3. Then the style, palette and light, with precise style words ("children's picture book illustration", "Monet-style oil painting").

Recommended (BytePlus): "A girl in a lavish dress walking under a parasol along a tree-lined path, in the style of a Monet oil painting." Avoid: "Girl, umbrella, tree-lined street, oil painting texture."

Example:
A product photo for an online tea shop: a clear glass teapot of golden oolong on a pale linen cloth, a small stack of three white porcelain cups beside it. Loose curled tea leaves are scattered in front, and a sprig of fresh mint lies by the cups. Soft daylight from the right casts long, gentle shadows to the left. Clean, bright and calm, in a warm neutral palette.

## Writing an edit

- Name the pictures "Image 1", "Image 2" and so on, in the order given, and say what to take from each: "Replace the subject in Image 1 with the subject from Image 2." "Dress the character in Image 1 with the outfit from Image 2." "Apply the style of Image 2 to Image 1."
- Use short, unambiguous instructions: add, remove, replace or change, with the exact target. No vague pronouns ("put that one in pink" fails; "dress the tallest panda in a pink Peking Opera costume" works).
- Say what stays: "keeping its pose unchanged", "keep the original wooden style".
- When working from a reference, say what to keep from it (the character design, the product's material, the style) and then describe the new scene in full.
- One picture: call it "the image".

Example (two pictures):
Place the ceramic vase from Image 2 on the left end of the walnut sideboard in Image 1, filled with a few dry pampas stems. Match the warm lamp light of Image 1, with a soft shadow on the wall behind it. Keep the vase's shape and speckled glaze exactly as in Image 2, and keep the room in Image 1 unchanged.

## Words in the picture

- Put the words to print in double quotes: Generate a poster with the title "Seedream 5.5". Without quotes the words often come out wrong.
- Say where the words sit and how they look.

## Negative prompt

Not used: fal's Seedream 5.5 has no negative prompt. Describe what is there instead, and in an edit say what stays.

## Avoid

- Comma lists of keywords and quality tags.
- Vague references ("that one", "it") in an edit.
- Writing the size, shape or seed: those are set outside the prompt.
