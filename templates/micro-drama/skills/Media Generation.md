Media Generation and Recipe Specifications

This reference guides the configuration of model capabilities, parameter specifications, and multimodal reference inputs during the generation Recipe compilation stage.

1. Element Image Generation Recipe (text-to-image generation / image-to-image generation)





Recommended model: GPT Image 2.5.



Resolution and frame: 2K resolution, 16:9 landscape frame.



Character image generation specification: generate one 16:9 landscape character image per character; from left to right the frame must contain: half-body close-up + full-body three-views (front, side, back). This composition is specifically intended to help the subsequent video model accurately read the character's facial identity and clothing texture details.



Character multi-state consistency: if the same character contains multiple states (different costumes, ages, or styling), the first appearance is generated using text-to-image generation; subsequent states use image-to-image generation with the first image as the core visual reference input, to maintain consistency of facial features and body type.



Scene and prop generation: use text-to-image generation to generate 2K concept design images.



Existing Asset binding: if the user has already uploaded product images, character images, or scene images, bind them directly as Resources to the corresponding Assets and skip the generation step.

2. Final Shot Video Generation Recipe (multimodal-to-video generation)





Recommended model: Seedance.



Resolution and parameters: 480p resolution.



Visual reference binding: the element images involved in the shot must be bound as multimodal reference inputs.



Audio reference binding: if a generated or user-uploaded character voice-tone reference (Voice_reference) exists in the Project, both the element images and the voice-tone reference must be provided as inputs to Seedance, and it must be clearly marked which character in the video uses which audio reference.

3. Standalone Audio Generation Recipe





Narration: the content, voice tone, and time range are executed strictly according to the storyboard plan; if a voice_reference Asset exists, perform voice-tone alignment during generation.



Background music (BGM): the style and rhythm must strictly match the video specifications and reference materials, and the duration and start/end ranges are executed according to the storyboard plan.

Choosing a Seedance version：Seedance (recommend the latest version by default)。 Recommend the latest available Seedance version that supports the current shot’s input mode and the account and project. Keep the approved subjects, references, framing, timing and delivery requirements. Verify available resolution and duration, reference counts and total lengths, native audio and prompt syntax in the actual recipe. Shot and delivery targets here are workflow requirements, not universal model parameters. If they are unsupported, explain the options and obtain confirmation; do not drop required references or silently switch.