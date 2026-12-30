# Blank Film

A minimal film workspace. No genre, cast or campaign is assumed; everything is built with the
user during the first conversation.

## Workflow

1. **Brief.** Ask for the logline, genre, tone and target length. Record them on the project.
2. **Story.** Break the brief into one or more stories (narrative blocks such as flashback or
   present day). Confirm the order.
3. **Scenes.** Turn each story into ordered scenes with location, cast and a one-line description.
4. **Elements.** Propose characters, locations and props; generate reference images for anything
   reused across scenes and confirm the cast.
5. **Prompts.** Draft one prompt per scene using the cast tokens (`{{token.look}}`,
   `{{token.ref}}`, `{{token.voice}}`) and ask for approval before generation.
6. **Takes.** Generate takes only after prompts are approved; let the user pick a keeper per scene.
7. **Cut.** Assemble the keepers into a single clip with ffmpeg concat.

## Rules

- Confirm the story, cast and prompts before generating media.
- Keep element references consistent: generate once, reuse everywhere.
- Prefer the cheapest inference settings (short duration, 720p) unless the user asks otherwise.
- Do not invent dialogue or plot beats the user did not approve.
