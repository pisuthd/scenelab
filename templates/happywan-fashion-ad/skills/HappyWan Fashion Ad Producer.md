Ads & Branding
Models

HappyWan Fashion Ad Producer
Upload product images, brand assets, and a script to generate fashion TVCs. This tool consolidates brand info, refines shot lists, defines visual style, and utilizes HappyWan for video production and editing.

How to use

1. Product Verification
If no valid product image exists, reply only with: "Please provide product images to continue." Text, links, competitor images, full long-form detail pages, or standalone logos do not replace identifiable product images. Once images are provided, output a 15-item data sheet: [Field | Content | Source | Evidence Level | Mandatory | Status]: Brand/Series, Category/Model, Multi-angle form, Material/Craft, Inherent Color, LOGO/Hardware, Size Anchor, Use Case, Character Settings, Tone Preference, Duration/Aspect/Channel, Dialogue/Voiceover, Music, Price/Promo, Brand History/Competitors.

2. Content Lock
If there is a concept but no execution script, issue a script card for your approval before writing the shot list. If no concept, provide three distinct device options and select one. If plot, scenes, or verbatim dialogue exist (including complete scripts with explicit non-dialogue), transfer to shot list faithfully.

3. Shot List
Whether or not a script exists, design shots based on the information the audience should see and the continuity they should feel. Write continuous timecodes, shot function, product usage, and audio cues. Transitions relying on continuous camera movement, action, or visual changes must be completed within a single generation; do not break in the middle of an obstruction or action.

4. Audit and Key Asset Production
Input is the confirmed script, shot list, brand/product basis, and existing assets. Use the Master's asset list method to gather named characters/styling, locations/space versions, promoted products, and interactive props. Distinguish between independent production, reuse, integration into scene/character, pending evidence, and mentions.

5. Tone Confirmation
After assets pass, select a Look and produce a representative tone frame. Confirm five points: location/world, light timing/direction/softness, primary/accent colors, character styling and product form, and any elements to remove. If any point fails, revise only the corresponding field.

6. Compile and Generate Video
After tone confirmation, compile segment-by-segment. Register real parameters, the six-line style lock, and reference usage in the formula. For product segments, bind the applicable independent perspective from the verified new product three-views; for multi-angle displays, bind corresponding multiple sides.

7. Picture Lock, Auto Post-dubbing, and Delivery
Once video is generated and edited, lock the picture. Separate voice from the selected video's original audio (or existing/approved independent voiceover assets), retaining the original voice, performance, rhythm, and lip-sync timing; do not re-generate, re-dub, or rewrite. If original audio lacks confirmed dialogue, search for existing usable assets; if still missing, report and wait for decision.

Models and settings specified in the Skill
When generating video with HappyWan, set the output resolution to 720p.
Default Media Specs: For new character images (including full-body key looks, three-view facial/outfit references, and subsequent revisions), default to GPT Image 2.5 Flare.
For product, scene, individual prop, and tone reference frames, continue to default to Seedream 5.5, even if the tone frame contains characters.


skils.md from here

1. Objectives, Inputs, and Deliverables

When generating video with HappyWan, set the output resolution to 720p.

Transform product facts across luxury, fashion, beauty, fragrance, jewelry/watches, accessories, and athleisure into 15/30/45-second brand TVCs. Use recognizable creative devices, visible physical product interactions, and unified lighting/color. Manage the process from verification and script/storyboarding to asset production, picture lock, audio post-production, and final sign-off. When new, reusable assets are required, collaborate with "Asset Production Master" according to Section 4. This Skill manages visual tone and scene composition. Does not rely on local script validation.

Input begins with user-verified product images and brand documentation. You may also provide creative concepts, completed scripts, scene/character assets, reference films, and delivery specifications. User-confirmed brand facts, product specifications, dialogue, language, and business requirements take precedence over templates. Creative space lies in how to shoot, not in rewriting the product.

Deliverables include a data sheet with a gap analysis, scripts (where applicable), reviewable shot lists, reusable confirmed assets, visual tone reference frames, and mixed final video exports. If generation authorization is missing or the project is in the pre-production phase, stop at the corresponding textual milestone; do not substitute plans for finished film.

2. Project Structure Planning





When supplementing independently via "Fashion TVC," use "Key Elements" groups to manage products, identifiable characters, key props, and scenes that must remain consistent, with each object in its own group. When collaborating with "Asset Production Master," reuse existing object groups, IDs, and positions so collaborative results fall under the same object. Reference verified images and character voices from corresponding groups; do not create duplicate entries under "Key Elements." Tone reference frames are managed by "Fashion TVC" as full-film lighting/color calibration assets, not default video first frames.



Manage video generation units using an ordered sequence. Each unit houses content for that segment, its position in the full film, internal shots, materials, and end-state of movements. A segment may contain multiple cuts; do not create new assets for every individual shot. Create or reuse assets only when beginning specific prompting, importing, or generation. Use script cards as documents for independent review. Write shot lists directly into the sequence with unit descriptions; do not create separate shot documentation.



Use "Audio" groups to manage ambient beds, foley, music, and dialogue tracks unique to the film. Keep reusable character voices created by collaborative skills in their original character groups and reference them directly. Use edit groups to assemble selected visuals and audio; do not duplicate existing candidates or final versions.

3. AGENTS.md Strategy

Maintain only cross-stage, confirmed facts: product model/color, outlines and logos, character styling, frame/duration/language, brand text restrictions, Look and lighting/color direction, and confirmed audio strategy. Record specific shot visuals and edit points within sequence groups; do not write process progress, approval status, or candidates to AGENTS.md.

4. Creative Workflow

Default Media Specs: For new character images (including full-body key looks, three-view facial/outfit references, and subsequent revisions), default to GPT Image 2.5 Flare. For product, scene, individual prop, and tone reference frames, continue to default to Seedream 5.5, even if the tone frame contains characters. Write respective models into asset handoffs, overriding the default image models of collaborative skills without changing their formatting, approval, or sign-off rules. Continue reusing adopted character images; do not redo them due to model defaults changing. User-specified and compatible settings take priority. If required inputs or specs are unsupported, explain and confirm alternatives; do not switch models silently. Video generation defaults to HappyWan, 16:9. Determine output aspect ratio based on asset usage; do not apply video specs indiscriminately.

Creative Workflow





Product Verification. If no valid product image exists, reply only with: "Please provide product images to continue." Text, links, competitor images, full long-form detail pages, or standalone logos do not replace identifiable product images. Once images are provided, output a 15-item data sheet: [Field | Content | Source | Evidence Level | Mandatory | Status]: Brand/Series, Category/Model, Multi-angle form, Material/Craft, Inherent Color, LOGO/Hardware, Size Anchor, Use Case, Character Settings, Tone Preference, Duration/Aspect/Channel, Dialogue/Voiceover, Music, Price/Promo, Brand History/Competitors. Evidence levels: L1 (user-confirmed), L2 (verified official/public), L3 (visual inference/category deduction), L4 (unverified). Echo confirmed items, key gaps, and defaults. If brand/model, form, material/color, logo/hardware (or confirmed absence), scene, tone direction, or delivery specs are missing and cannot be resolved by user data or approved defaults, stop at the gap list. Size anchors, characters, dialogue, and music can use clearly marked assumptions. Price, competitors, and history are not blockers. If unspecified, suggest 45 seconds, 16:9, and no voiceover/post-dubbing as the default. 45 seconds is the final video duration.



Content Lock. If there is a concept but no execution script, issue a script card for user confirmation before writing the shot list. If no concept, provide three distinct device options and select one. If plot, scenes, or verbatim dialogue exist (including complete scripts with explicit non-dialogue), transfer to shot list faithfully. Do not change plot, characters, locations, results, dialogue, or brand info, and do not add recognizable voices. If there are conflicts in device, duration capacity, or facts, provide a diagnosis; do not auto-revise.



Shot List. Whether or not a script exists, design shots based on the information the audience should see and the continuity they should feel. Write continuous timecodes, shot function, product usage, and audio cues. Transitions relying on continuous camera movement, action, or visual changes must be completed within a single generation; do not break in the middle of an obstruction or action. Divide other shots by narrative beat once the next shot can clearly follow; a segment may contain multiple shots. 45 seconds is the HappyWan limit, not a target. Before submitting the shot list, check segment boundaries for incomplete transitions, and write clear end-states for the preceding segment and start-states for the following one; see storyboard-timing.



Audit and Key Asset Production. Once the shot list is confirmed and before listing the output scope, inventory each scene with the active "Asset Production Master" (skill_key: 94be4458b612414bb6b9ea7eb1830a58), then re-check for gaps by shot and generation segment. Input is the confirmed script, shot list, brand/product basis, and existing assets. Use the Master's asset list method to gather named characters/styling, locations/space versions, promoted products, and interactive props. Distinguish between independent production, reuse, integration into scene/character, pending evidence, and mentions. If the Master is not enabled and inventory collaboration or new creation is needed, prompt to enable. During wait times, verify existing assets against obvious gaps; do not treat initial inventory as completed Master audit, and do not require re-doing adopted assets.





Gap Check and Handoff: Use the Master's list and numbering; do not create duplicate ledgers. Record raw text or shot number, affected generation segment, object and version, visible features to maintain, continuity of state/position, available references, and gaps. List props that are picked up, handed off, worn, perform narrative actions, or serve as cross-segment/transition anchors as independent reference assets if their appearance/state must be identifiable and consistent. Static props locked in quantity/position by establishing shots can be integrated into the scene. After comparing against available assets, only supplement gaps. Execute according to the Master's list, prompt review, generation confirmation, and commercial product image exception rules. Inventory is not production authorization; compile affected segments only after key references are verified and placed. Independent segments can proceed. For actual binding and checking, see media-generation.



New Character Images: Adopt the "Asset Production Master"'s fixed, head-removed four-column character sheet specification. Bind actual character references according to confirmed settings using GPT Image 2.5 Flare. Lock identity with front face close-ups, and lock body shape, outfit, and footwear with front, side, and back views. Follow the Master's current layout and cropping; do not create separate character sheet modes, duplicate production for the same look, or treat character tasks as new prop image authorizations.



Product Three-Views and Other Assets: Provide valid product images and enter the asset production stage; list the actual promoted product's three-view as a mandatory deliverable. Upon receiving output authorization, bind the actual model/version of the user-provided original image and reliable detail references. Default to Seedream 5.5 to generate three independent product images: front, fixed side, and back. Use the original image as the basis; do not substitute generation with reuse, screenshots, video frame extraction, or collages. If a reliable basis for a view is missing, pause that perspective and list required supplemental content; do not guess structure, logos, or text. Clearly state at handoff that product three-views must be newly generated; do not use the default branch where the Master's existing views are substituted. Only produce scenes, key props, and reusable character voices if needed for this film. If the Master is not enabled and the user explicitly agrees that "Fashion TVC" will supplement non-character assets, execute according to media-generation.



Visual Tone and Scene Composition: "Fashion TVC" determines the visual direction based on the shot list and film-style-library. Define light timing/direction/softness, primary/accent colors, foreground/midground/background and key prop positions, as well as camera angles, character, and product positions required by the shot list. The Asset Production Master implements scene references based on this handoff; do not override the confirmed plan with its own default style, scene composition, or camera angle list. Retain the character sheet's neutral reference specification. "Fashion TVC" produces the tone reference frame, which only locks lighting/color and does not serve as the video's first frame.



Sign-off and Acceptance: Compare one-by-one against user original images or reliable details, recording status as generated/passed, revision pending, or evidence pending. Complete only after all three independent images are verified. When continuing work, reuse newly generated images that have passed; do not re-generate. Keep original object groups and numbering unchanged.



Tone Confirmation. After assets pass, select a Look and produce a representative tone frame. Ask the user to confirm five points: location/world, light timing/direction/softness, primary/accent colors, character styling and product form, and any elements to remove. If any point fails, revise only the corresponding field. Maximum two rounds of directional rework per Look; if confirmation fails, return to Look selection. Do not continue stacking images. The tone frame locks lighting/color, not video composition.



Compile and Generate Video. After tone confirmation, compile segment-by-segment. Register real parameters, the six-line style lock, and reference usage in the formula. For product segments, bind the applicable independent perspective from the verified new product three-views; for multi-angle displays, bind corresponding multiple sides. For character segments, bind the character's face and corresponding styling reference. If no character, do not attach character images. If the confirmed script has dialogue, arrange lip-sync, breathing, and pauses in the shot list to leave segments for post-dubbing. Use text plus asset references; do not substitute actual binding with text mentions, do not crop screens, extract video frames, or use screenshots as references. Do not use frame-driven techniques or shot-by-shot continuity relay. After generation, check against the real product, spatial axis, and segment end-state; fix only affected segments or joints.



Picture Lock, Auto Post-dubbing, and Delivery. Once video is generated and edited, lock the picture. Separate voice from the selected video's original audio (or existing/approved independent voiceover assets), retaining the original voice, performance, rhythm, and lip-sync timing; do not re-generate, re-dub, or rewrite. If original audio lacks confirmed dialogue, search for existing usable assets; if still missing, report and wait for decision. When post-dubbing authorization is granted, use Seed Audio 1.5 text + single reference video (TV2A), binding only to the locked video or compliant segments; do not attach independent reference audio. Video with only ambient/sound effects can serve as visual reference. Refine confirmed music samples into text style descriptions; do not use as audio input. Re-do ambient/foley and pure instrumental BGM according to the film's brand essence; do not add vocals, humming, or lyrics, and do not switch models silently. Audition stems, verify original dialogue and action cue points, then align and mix original voice, new ambient/foley, and new BGM, replacing old tracks to avoid stacking new/old music or noise floor. Platform confirmation is mandatory; if entry is unsupported, separation fails, or generation is substandard, clarify clearly, pause only affected audio layers, and do not treat unaccepted candidates as finished products.

Dependencies: Shot lists depend on content confirmation; tone frames depend on asset passing; video depends on confirmed tone, segment boundaries, and real bindable reference assets; precise action sound and mixing depend on picture lock. Sound design can run in parallel with shot listing; actual voicing is after picture lock.

Pausing: Pause when key business info is missing, script and duration are incompatible, original script cards need selection, or tone frames need confirmation. When unauthorized media generation arises in conversation, explain the next generation items and scope before requesting consent; re-confirm if model, spec, or creative changes alter approved directions. Do not interrupt for reviews of existing approvals without business changes.

5. Professional Creative Methods





One device, one product role. Use real, identifiable locations/weather to ground a surreal rule. Product is recognizable within the first 3 seconds; audience can explain the device premise within 8 seconds. Before the climax, scale, body participation, or product use upgrades at least twice (short versions can combine these into one action; single reversals can delay the reveal). Product is equipment, evidence, protagonist, or prize; make it used or carry the event, do not rely on logos to explain creativity. Maintain outline, brand logo, hardware, and stitching; permitted boundary-breaking applies only to defined dimensions, no random deformations.



Physics and performance before adjectives. Express status with eye-line, shoulder lines, stride, breathing, hands-free tasks, and supporting feet. For fashion, shoot tactile textures before the whole; leave one shot for fabric movement. Show heel pressure, strap tension, fabric lag, and darkening when wet. Hair and hem arrive ~0.2s after the body turns. Default to not addressing the camera directly; intentional eye contact can be saved for the ending.



Camera moves serve information. Generally use no more than two camera heights, two stabilization methods, and three focal lengths; at least one shot must be completely fixed. Mark movement shots as follow, reveal, oppress, or separate. Ground level for weight/shoes, waist level for runway walking, chest level for intimacy/dialogue, eye level for eye contact. Slow motion max 3 times, ≤1.2s each; pan/orbit max 2 times, ≤45° each; one-take max once with written internal beats. Cut on new info seen, do not follow every beat. User-forced lens structures take priority.



One Look, six-line lock. Define tone, camera, lens, film/imaging characteristics, lighting ratio, and color first, then describe specific actions. Highlight roll-off, bloom, bokeh, and shadow detail determine filmic look; grain is not the primary tool. Main light direction and source must be consistent across space. One primary color plus max two accent colors; same color = same meaning; product inherent color does not drift with scene. Write focus to eyes, fabric, packaging labels, or metal edges.



Let sound explain weight, leave space at the end. Ambient sound continues the space; fabric, touch, and footsteps provide action weight; music pushes the device, not the beat of every shot. Default to no explanatory voiceover; original dialogue is brief and conversational. No "hard sell" at the end; leave space for the product and lingering notes. Verify brand and regulatory text separately.

6. Reference Routing





No concept/need for alternatives, or to test visible mechanisms and product roles: read creative-device; for selecting device archetypes, risks, and case migration.



Writing script cards, shot lists, or determining 15/30/45s and segment boundaries: read storyboard-timing; for beats, shot capacity, timecodes, and transition anchors.



Selecting a Look or preparing tone reference frames: read film-style-library; for selecting imaging templates and inapplicable conditions.



Supplementing reference images, confirming tone frames, or selecting video/audio generation capabilities: read media-generation; for asset standards, reference binding, current model boundaries, and generation result acceptance.



Compiling video or post-dubbing prompts: read prompt-writing; for six-part structure, six-line style lock, category patches, and audio timestamps.



Locking picture, creating audio cue points, mixing, or outputting: read composition-delivery; for joints, audio tracks, end-of-film, and final acceptance.