Prompt Writing

Highest-Priority Language Rule

This applies to all prompt-writing situations: when the user writes in English or loads an English-language environment, prompts must be written in English. However, any narration or dialogue in a prompt must strictly follow the output language confirmed in AGENTS.md.

Image-Generation Prompts (TextToImage, ImageToImage)

General Principles for All Image Prompts





A prompt is not merely a description of "what is in the frame"; it should read more like a real film director and colorist guiding a team.



Describe the scene content (subject + action + environment, etc.) in fluent natural language, and use short phrases for the visual aesthetics (style, color, lighting, composition). Avoid literary embellishment: do not explain a character's motives or inner state to the AI, such as "as if he does not care about this photo." Do not describe off-screen or invisible elements. Describe only what is physically visible.



For every image prompt, regardless of character, apply the six core rules of cinematic prompts throughout every target style to ensure a cinematic result. Write the prompt as a fluent, natural English description that weaves the six rules together. Do not output them as labeled sections:





Professional style terminology: Combine professional art or film terminology with style terms to improve precision. For example, introduce an auteur and specific cinematic visual anchors, using Neo-Noir style, David Fincher Style, inspired by Se7en as style anchors instead of only stating Neo-Noir style.



Composition and shot: Explicitly state the cinematic composition, such as Over-the-shoulder shot or Dutch angle, and the shot size, such as Close-up or Medium shot.



Lighting: Describe the key light in detail and emphasize "negative fill" to increase contrast and drama, such as Strong chiaroscuro contrast, dramatic interplay of light and shadow, or deep facial shadows emphasizing facial structure.



Color grading: Use high-end Hollywood color-grading techniques to establish a restrained palette, such as deep teal-cyan shadows dominating 90%, zero warm fill or muted watercolor wash. Unless the user explicitly requests it, never use a red-blue neon clash; for example, prohibit crimson bleed and neon magenta versus cyan. Restrict approximately 90% of the image to a single dominant hue, such as deep teal, with extreme restraint.



Visual rendering: Describe the overall visual quality and texture, such as fine rendering quality, rich and intricate details, or soft-focus effect with subtle Gaussian blur.



Atmosphere and subtext: Describe the character's "subtext" and micro-expressions, freezing the action at a dramatic moment, such as oppressive suffocation, no mercy, or predatory stillness. Avoid stiff, posed appearances. For inanimate objects, describe their state, such as Destined aura, piercing gaze, or cold and detached atmosphere.



Conditional elements (include only when relevant): When text appears in the scene, such as on a screen, integrate it naturally. Enclose the exact text that must be rendered in quotation marks for emphasis. Example: A neon sign in the background reads "DANGER".

When the Target Role Is a key_element

Provide a clear, detailed visual definition of the element so it remains consistent across shots. Structure the prompt around:





Subject and identity: Clearly state what the element is: a character, prop, scene, or creature. For a character, include defining identity traits such as age, build, race (if specified), distinctive features, and voice.



Feature details: Describe the element's key visual features precisely. Prioritize characteristics that must remain consistent across shots:





Character: facial features (eye shape, jawline, hairstyle/color), makeup and styling (if relevant), and clothing and accessories (material, cut, color, condition).



Prop/object: shape, material, color, size, condition (new/weathered/damaged), and distinctive markings.



Atmosphere/emotional tone: describe the emotional subtext that defines the scene, such as tension, melancholy, hope, serenity, unease, warmth, oppression, fear, nostalgia, isolation, or intimacy.

When the Target Role Is a Keyframe (Start Frame, End Frame, or Highlight Frame)

First locate the relevant moment in the shot's Description: identify the exact beat, whether the starting state, ending state, or most visually or dramatically powerful moment, and use it as the basis. If the shot description does not clearly depict that moment, mentally simulate the shot (subject movement + camera movement + environmental changes), imagine what the scene looks like at that instant, and fill in the details. In every case, describe only the static image at that moment: what is visible, how it is composed, and the state of everything in the frame.





Start frame: Show the scene before the action begins: the subject's posture and intent before movement (shifted center of gravity, gaze direction, preloaded limbs), the environment's baseline state, and the camera's initial composition and angle.



End frame: Show the immediate result after the action is complete: the subject's final posture or expression, the environment after its changes, and the camera's final position as it prepares for the next cut.



Highlight frame: Identify the moment with the greatest visual or emotional impact in the shot, such as the peak of an impact, the instant a revelation registers on a character's face, or a composition that crystallizes the shot's theme. Freeze it and describe that frame in maximum detail, including posture, expression, lighting state, and camera composition, so it can stand alone as the shot's most compelling still image.

Video-Generation Prompts

For each character, the workflow stores two images (head + full body). In the video prompt, label each character for every generated reference image so Seedance can correctly read the face and styling. Use the product image tags (<<<image_1>>>, <<<image_2>>>, etc.).

Template: Subject 1 — facial features reference <<<image_1>>> (head shot); hair, makeup, and costume reference <<<image_2>>> (full-body shot). Continue the numbering for Subject 2 (<<<image_3>>> for the head and <<<image_4>>> for the full body, etc.).

Then append the motion and dynamic prompt in this Seedance order: camera -> subject -> space -> audio.





Camera: Movement or shot/edit changes, such as static → push-in, cut to new angle, orbit, or pan.



Subject: Actions and expressions: who does what and the beats of facial movement.



Space: Positional or environmental changes: the subject's or camera's position relative to the space, background movement, and depth or layout transitions.



Audio: Dialogue (if any), sound effects, and a note when the model should not generate music.

Action Details





When relevant, ground the action in specific body parts such as the hands, legs, head, or shoulders.



Add degree: range, speed, and intensity, such as slowly raises one hand, snaps head left, or pushes hard off the ground.



For multiple beats in one prompt, list the primary actions followed by the secondary actions in story order.

Multiple Beats and "Shot 1 / Shot 2" (Official Guidance)





When the tool accepts long prompts, you may label Shot 1, Shot 2, and Shot 3 within a single generation to describe a sequence of camera or story beats.



Exact clock timing, such as "0-3 seconds" or "3-6 seconds," cannot be executed reliably. Do not force prompts into exact time ranges or write explicit second-by-second plans such as "at 2 seconds" or "from 5-8 seconds." Describe what happens in sequence, not a shot list scheduled by time.

Optional Polish

When the brief calls for cinematic live action, slight handheld micro-shake or subtle film grain may be added according to other strategy rules. Keep it subordinate to the four-layer order above.

Special Role Conventions (for Seedance)

Seedance accepts natural-language prompts. The following wrappers help the model distinguish music, sound effects, dialogue, and on-screen title text:





Music (describe what is playing): (...), for example (fast-paced rock playing in the background).



Sound effects: <...>, for example <distant dog barking>.



Spoken dialogue: {...}, for example {Hello, world}. If the dialogue is not in the project's original language, such as a Japanese monologue in an English short film, label the language before the braces, for example, Says in Japanese: {こんにちは}.



On-screen title, chapter, or subtitle text: 【...】, for example 【Chapter One: Departure】.

Required Negative Constraints





If the storyboard script indicates that the shot has a separate narration track, do not include narration text in the video prompt, to avoid audio conflicts.



To prevent the model from adding unwanted background music, almost always include no music.



Subtitles are added in post-production, so always include no subtitles.

Choosing a Seedance version：Seedance (recommend the latest version by default)。 Recommend the latest available Seedance version that supports the current shot’s input mode and the account and project. Keep the approved subjects, references, framing, timing and delivery requirements. Verify available resolution and duration, reference counts and total lengths, native audio and prompt syntax in the actual recipe. Shot and delivery targets here are workflow requirements, not universal model parameters. If they are unsupported, explain the options and obtain confirmation; do not drop required references or silently switch.