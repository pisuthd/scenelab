# Micro-Drama 15s (overlay on Script-to-Video)

This skill does not replace the production skills in this pack. Read and follow **Script-to-Video**, **Prompt Writing**, **Media Generation** and **Composition Delivery** for how to write the script treatment, storyboard, characters/locations/props, camera and lighting, image/video prompts, shots and final assembly. This file only adds the micro-drama story shape and the 15-second vertical constraints on top of them.

## When to use
The user asks for a short vertical drama or gives a one-line pitch (e.g. "micro-drama 15s: Two sisters, a secret letter, a storm").

## Story shape (3 beats, default 15 s)
Write a short treatment first (in the reply or as the `beat` of each scene), then follow the Script-to-Video workflow:
1. **Hook (0–5 s)** — strongest image or line first. Introduce the two leads and the secret object. No slow establishing shot.
2. **Conflict (5–10 s)** — one clear reversal: the secret is exposed, someone lies, or the storm forces a choice. One short line per character.
3. **Cliffhanger (10–15 s)** — cut on the unresolved moment (letter half-read, door opening, thunder hiding a name). Never resolve it.

## Overrides to the production skills
- Frame is **9:16** (not 16:9); scenes are 4–6 s and durations sum to the requested total (15 s default).
- Storyboard is 3 scenes with 1–2 shot setups each; use the camera language, lighting and look rules from **Script-to-Video** and **Prompt Writing** (shot size, angle, movement, key light/negative fill, restrained grade, visible action only).
- Characters, locations and props follow **Media Generation** element rules: one reference image per element (character sheet, scene concept, prop), reused across scenes by token (`{{mina.look}}`).
- Video prompts follow **Prompt Writing** and **Media Generation**: cast references plus a concrete moment description, action, emotion, camera move and transition; keep the same face, hair, wardrobe and look in every scene unless a beat changes them.
- Delivery follows **Composition Delivery**: assemble in scene order, keep dialogue/narration aligned, check the final cut.

## Dialogue and credits
- At most two short spoken lines in 15 s; leave room for the cliffhanger.
- Reference image 1 credit; video 8 credits/second. State the cost before generating.
- Prompts are drafts until the user approves them; never approve your own prompts.
