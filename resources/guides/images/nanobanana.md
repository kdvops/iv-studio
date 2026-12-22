# Nano Banana (Google's Gemini image models: Nano Banana 2.1 and Nano Banana 3)

Source: https://ai.google.dev/gemini-api/docs/image-generation (Prompting guide and strategies, Best Practices, Limitations)
https://deepmind.google/models/gemini-image/prompt-guide/
https://deepmind.google/models/model-cards/nano-banana-3/
https://fal.ai/models/google/nano-banana-3 and https://fal.ai/models/google/nano-banana-3/edit
Confidence: high for the prompting rules (Google's own guide and API docs, read 2026-12-08). Nano Banana 3 came out on 2026-12-08; Google's guide covers the whole Nano Banana family, with no separate guide for 3.

## How it reads a prompt

- A thinking model: it reads the whole prompt, plans the picture, then draws it. Describe the scene; don't list keywords. A full, connected paragraph beats a pile of words.
- Even a short prompt gives a good picture, but every detail you add is control. Be specific: not "fantasy armour" but "ornate elven plate armour, etched with silver leaf patterns, with a high collar and pauldrons shaped like falcon wings".
- Say what the picture is for. "A logo for a high-end, minimalist skincare brand" beats "a logo".
- There is no negative prompt. Say what you want instead of what you don't ("an empty, deserted street with no signs of traffic", not "no cars").
- Very good at lettering, layouts, diagrams and real-world knowledge (places, eras, how things work).
- Takes reference pictures: Nano Banana 3 up to 14 in IV Studio, Nano Banana 2.1 up to 10. Google: it keeps up to 4 characters and up to 10 objects faithful in one picture.
- The size, shape and seed are set outside the prompt.

## Writing a new picture

Google's template for a photo: "A photorealistic [type of shot] of [subject] in [setting]. [The light]. Shot from [camera angle] with [lens]."

1. Open with the kind of picture and what it's for: a product photo, a poster, a children's book page, a sticker, a diagram.
2. The subject in detail: who or what, how they look, what they wear, how they're posed.
3. What's happening: the action, falling, floating, making coffee.
4. The setting: where, when, what surrounds the subject.
5. The light and mood: source, direction, colour, time of day.
6. Framing with camera words: close-up, wide-angle shot, macro shot, low-angle perspective, 85mm portrait lens, shallow depth of field.
7. For a busy scene, build it in steps: "First, a background of ... Then, in the foreground, ... Finally, ...".

Example:
A photorealistic close-up product photo for a coffee brand's website: a matte black ceramic mug of black coffee on a light oak counter, steam rising in a thin curl. Soft morning window light from the left, a gentle shadow falling to the right. A few roasted beans scattered near the base, the background a softly blurred kitchen in warm cream tones. Shot at eye level with an 85mm lens and a shallow depth of field.

## Writing an edit

- With one picture, call it "the provided image" or "the image". Google's template: "Using the provided image of [subject], please [add / remove / change] [element]. Make sure the change [fits the light, matches the style, sits naturally]."
- With several pictures, name them by order in plain words: "the first image", "the second image", and so on, and give each a job: the person, the outfit, the room, the style. Google's example: "Take the blue floral dress from the first image and let the woman from the second image wear it."
- Say exactly what changes, and that everything else stays: "Change only the jacket to deep green leather. Keep everything else exactly the same: her face, pose, the room and the light."
- For a person or product that must stay recognizable, say so: "Keep her face and features exactly as in the first image."
- The model matches the original's style, light and perspective by itself; say how the change should blend in.

Example (two pictures):
Create a professional e-commerce photo. Take the tan leather backpack from the first image and place it on the wooden bench in the second image, leaning against the armrest. Match the soft afternoon light and shadows of the second image. Keep the backpack's shape, stitching and brass buckles exactly as in the first image, and keep the bench and the park behind it unchanged.

## Words in the picture

- Put every word to print in double quotes, exactly as it should read: "Happy Birthday".
- Describe the lettering: "bold sans-serif", "neon cursive signage", "hand-painted serif", its colour and where it sits.
- Words in another language: write the prompt in English and quote the exact words in their own language and script.
- Keep it short and clear; a title and a line or two work best.

## Negative prompt

Not used: there is no negative prompt. Google calls the fix a "semantic negative": describe the scene as you want it ("an empty, deserted street with no signs of traffic") instead of listing what to leave out.

## Avoid

- Lists of keywords, weights, "masterpiece", "8k" or quality tags.
- "No", "without" and "don't" for things to leave out: describe what is there instead.
- Numbers for the size, shape or seed: those are set outside the prompt.
