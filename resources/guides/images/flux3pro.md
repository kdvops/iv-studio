# FLUX 3 (Black Forest Labs' FLUX 3 Image, on fal.ai)

Source: https://docs.bfl.ml/guides/prompting_summary.md
https://docs.bfl.ml/guides/prompting_unified_basics.md
https://docs.bfl.ml/guides/prompting_unified_building.md
https://docs.bfl.ml/guides/prompting_unified_technical.md
https://docs.bfl.ml/guides/prompting_editing_overview.md
https://docs.bfl.ml/guides/prompting_editing_multi_reference.md
https://fal.ai/models/blackforestlabs/flux-3/text-to-image and https://fal.ai/models/blackforestlabs/flux-3/edit-image
Confidence: high (BFL's own guide for FLUX 3 Image, read 2026-12-08). This is the full FLUX 3 model that runs on fal.ai, not the local Flux 3 Klein, which has its own guide.

## How it reads a prompt

- The prompt carries everything: there is no negative prompt, guidance or seed.
- A short prompt works, because FLUX 3 expands it into a detailed caption by itself. Write more only for what you want to control: positions, light, text, a layout.
- Natural language. Use sentences for relationships (who holds what, what stands behind what, where the light comes from); short phrases are fine for style, colour and light.
- Structure matters more than length. Name only what you could point to in the frame; no "beautiful", "iconic" or "masterpiece".
- Takes up to 10 reference pictures. The first one sets the shape of an edit.

## Writing a new picture

BFL's order (a habit, not a rule: put first whatever matters most):

1. Picture type and medium, in one opening sentence: "High-angle black and white photograph with a grainy film texture", "Minimalist graphic illustration", "Ultra-wide cinematic shot".
2. The subject and what it's doing. Describe relationships directly ("one looking relaxed and the other asleep").
3. The setting and what surrounds the subject.
4. The light: source, direction, quality and colour ("soft golden rim light").
5. Framing and detail: shot size, angle, lens, depth of field, and the small specific details that make it yours.

Be concrete about style: "the grainy texture of mid-20th-century colour film" says more than "vintage". For a close-up, name the subject and its framing first and put the surroundings later, or the model pulls back too far.

Example:
Candid pet photograph of a golden retriever mid-leap, chasing a tennis ball across a sunlit hardwood floor in a cosy living room. A trail of muddy paw prints runs behind it toward the open doorway. Warm afternoon light streams through sheer curtains on the left, a shallow depth of field, 35mm lens.

## Writing an edit

- Write the change as an instruction: "Change the colour of only one bird in the middle to deep magenta." "Remove the lamp on the left table."
- Name the pictures by position: "image 1", "image 2", the same words every time. Put the picture being changed (the scene or base photo) first.
- Say what each picture supplies: the subject ("the woman in image 2"), a product ("the bottle from image 3, label facing the camera"), the setting ("the kitchen in image 1") or a style ("in the style of image 4").
- Say how the pieces relate and where they go: "the woman in image 2 sits on the swing in image 1, with the cat from image 3 on her lap."
- Say how the new part fits (it takes the light of image 1) and close with what stays unchanged.

Example (two pictures):
Place the vintage red van from image 2 on the gravel drive in image 1, parked at an angle in front of the barn. The van takes the low evening light of image 1, with a long shadow across the gravel. Keep the van's shape, chrome and paint as in image 2, and keep the barn, fence and sky in image 1 exactly unchanged.

## Words in the picture

- Put the exact words in double quotes, then say where they go and how they look: Below the scene, bold serif typography reads "OPEN LATE".
- Words in another script: write the prompt in English and quote the words in their own script.
- Colours can be given as hex codes ("#e01075") when the exact shade matters.

## Negative prompt

Not used: FLUX 3 Image has no negative prompt field. Ask what would fill the space and describe that: "an empty promenade" rather than "no crowds".

## Avoid

- Negative phrases. BFL's fix: ask what would fill that space and describe it ("an empty promenade", not "no crowds").
- Quality tags and keyword piles.
- Writing the size, shape or seed: those are set outside the prompt.
