Prompt Writing and Reference Material Strategy

1. General Language Principles (Highest Priority)

When the user inputs Chinese or a Chinese language environment is loaded, the prompt must be written in Chinese. However, content in the prompt concerning narration/dialogue must strictly follow the Output Language confirmed in AGENTS.md.

2. General Image Generation Prompt Principles





Role and positioning: the prompt should read as if a film director and colorist are directing on set, describing the scene content (subject + behavior + environment) in fluent natural language and describing visual aesthetics (style, color, lighting, composition) with short phrases.



Reject literary embellishment: do not explain a character's inner motives or invisible psychological state to the model (for example, writing "as if he does not care about this photo" is forbidden). Do not describe off-screen or invisible elements; describe only what is physically visible.



The 6 core rules of cinematic prompts (must be applied globally and integratively across all styles, written as fluent natural description, not output as section labels):





Professional style terminology: combine professional art or film terminology with visual style anchors (for example use Neo-Noir style, David Fincher Style, inspired by Se7en as the style anchor, rather than vaguely stating Neo-Noir).



Composition and shot: explicitly specify cinematic composition (such as Over-the-shoulder shot, Dutch angle) and shot size (such as Close-up, Medium shot).



Lighting: detail the key light and emphasize "negative fill" to increase contrast and drama (such as Strong chiaroscuro contrast, dramatic interplay of light and shadow, deep facial shadows emphasizing facial structure).



Color grading: use high-end Hollywood color grading techniques to set a restrained tone (such as deep teal-cyan shadows dominating 90%, zero warm fill, muted watercolor wash). Unless the user explicitly requests it, never use red-blue neon conflict (forbid crimson bleed, neon magenta vs. cyan). Restrict the image to using only one dominant tone across about 90% of the area — extremely restrained.



Visual rendering: describe the overall visual quality and texture (such as fine rendering quality, rich and intricate details, soft-focus effect with subtle Gaussian blur).



Atmosphere and subtext: describe the character's micro-expressions and frozen action (such as oppressive suffocation, no mercy, predatory stillness), rejecting a posed feel. For objects, describe their state (such as Destined aura, cold and detached atmosphere).





Conditional text specification: if text must appear in the frame (such as a background sign), the exact text must be wrapped in English double quotation marks, for example: A neon sign in the background reads "DANGER"..

3. Key Element Prompt Structure





Subject and identity: clearly state the element type (character, prop, scene, creature). Characters must include age, body type, distinctive facial features, and voice settings.



Feature details:





Character: facial features (eye shape, jawline, hairstyle/color), makeup and styling, clothing and accessories (material, cut, color, wear condition).



Prop/object: shape, material, color, size, condition (brand new/weathered/damaged), distinctive markings.



Atmosphere tone: define the emotional subtext of the scene (such as tension, melancholy, oppression, cold severity).



Negative requirement: to keep the frame clean, do not generate irrelevant text in element design images.

4. Keyframe Prompt Strategy





Start frame: show the scene before the action begins — the subject's posture and intent before movement (weight shift, gaze direction, limb preloading), the environment's baseline state, and the initial composition angle.



End frame: show the direct result after the action is completed — the subject's final pose or final expression, the environment's post-change state, and the camera's final position ready for the next cut.



Highlight frame: freeze the moment of strongest dramatic conflict or visual impact in the shot, describing pose, micro-expression, lighting, and composition in exhaustive detail.

5. Video Generation Prompt Rules (Seedance)

5.1 Four-Layer Order Structure

When writing motion and dynamics prompts, they must be organized strictly in the following four-layer order:





Camera — movement or shot/edit changes (for example static → push-in, cut to new angle, orbit, pan).



Subject — actions and expressions (who did what, facial action beats). Based on specific body parts (hands, legs, head, shoulders, etc.), note the degree (amplitude, speed, intensity, for example slowly raises one hand, snaps head left, pushes hard off the ground). List multiple beats in chronological order with primary and secondary actions.



Space — position or environment changes (subject or camera position relative to the space; background motion; depth/layout transitions).



Audio — dialogue, sound effects, and wrapper notes.

5.2 Multiple Beats and Shot Marking





Supports marking Shot 1, Shot 2, Shot 3 in a single generation for a sequence of camera or story beats.



Writing precise clock seconds is strictly forbidden (for example writing "0–3 seconds", "at 2 seconds", or "from 5-8 seconds" is forbidden); you must describe what happens in sequence, not a list arranged by time.



Optional polish for live-action style: a slight handheld micro-shake or subtle film grain may be added, keeping it subordinate to the four-layer order.

5.3 Syntax Wrapper Conventions

Seedance uses the following special wrappers to distinguish audio and text layers:





Music: (...), for example (fast-paced rock playing in the background).



Sound effects: <...>, for example <distant dog barking>.



Spoken dialogue: ..., for example Hello, world. When character dialogue exists in the script or storyboard, the dialogue text must be explicitly included. If the line is not in the Project's primary language, mark the language before it, for example Says in Japanese: こんにちは. The wrapper contains only the dialogue text; do not keep the quotation marks from the storyboard.



On-screen titles/chapters/subtitle text: 【...】, for example 【Chapter One: Departure】.

5.4 Mandatory Negative Constraints (must be included)





Narration isolation: if the storyboard shows that the shot contains a separate narration (voice-over, not character dialogue) track, absolutely do not write narration text into the video prompt, to prevent lip-sync and dialogue conflict.



Background music isolation: always include 'no music' in the video prompt to prevent the model from generating superfluous background music.



Subtitle isolation: always include 'no subtitles' in the video prompt to prevent unexpected subtitles from being burned into the frame.

Choosing a Seedance version：Seedance (recommend the latest version by default)。 Recommend the latest available Seedance version that supports the current shot’s input mode and the account and project. Keep the approved subjects, references, framing, timing and delivery requirements. Verify available resolution and duration, reference counts and total lengths, native audio and prompt syntax in the actual recipe. Shot and delivery targets here are workflow requirements, not universal model parameters. If they are unsupported, explain the options and obtain confirmation; do not drop required references or silently switch.