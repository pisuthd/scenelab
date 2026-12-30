Media Generation Recipe Specification

1. Element Asset Generation Recipe





Capability type: TextToImage / ImageToImage



Recommended model: GPT Image 2.5



Output resolution: 2K



Business use: Generate visual concept images for key scenes, props, and products; establish the visual direction and lock product colors, materials, features, and palette. Use ImageToImage to obtain variation references for products or scenes.

2. Final Shot Video Generation Recipe





Capability type: MultiModalToVideo



Recommended model: Seedance



Output resolution: 480p



Per-shot duration limit: Maximum 30 seconds (the model limit; each shot must be between 5 and 30 seconds).



Fallback model: When non-member access restrictions, review failures, or primary-model unavailability occur, prefer Wan3.0 Prime as the fallback model.



Multimodal reference input binding:





The reference inputs for each shot must include every element image appearing in that shot, including the product object, scene environment, and key prop elements.



For human or character subjects, ensure that both a head close-up and a full-body image are provided as reference image inputs.

Choosing a Seedance version：Seedance (recommend the latest version by default)。 Recommend the latest available Seedance version that supports the current shot’s input mode and the account and project. Keep the approved subjects, references, framing, timing and delivery requirements. Verify available resolution and duration, reference counts and total lengths, native audio and prompt syntax in the actual recipe. Shot and delivery targets here are workflow requirements, not universal model parameters. If they are unsupported, explain the options and obtain confirmation; do not drop required references or silently switch.