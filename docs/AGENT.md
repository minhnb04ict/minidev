# Devi, MiniDev's assistant (`@minidev/agent`)

How the AI assistant reads, changes and tests a child's project. For the block language it writes,
see [DSL.md](DSL.md); for providers and models, `packages/ai-providers/src/presets.js`.

## A turn

1. The session reads the project from the host (the editor, or a test) and compares it with how the
   assistant last left it, to find what the child changed by hand.
2. The model gets the system prompt (rules + every block it may use, ~1,500 tokens), the tools, and a
   message made of `<project>` (map), `<child_changes>`, `<notes>` and the child's request.
3. The model calls tools on a **draft** copy of the project, up to `maxSteps` (15) model calls.
4. The turn ends with the model's answer, or a question (`ask_user`).
5. `mode: 'ask'`: the draft waits for `accept()` / `reject()`. `mode: 'auto'`: applied at once.
   Every applied change keeps a checkpoint for `undo()`.

## Tools

| Tool | Does |
|---|---|
| `get_project_map` | overview: sprites, costumes, sounds, variables, messages (who sends/receives), script list with ids, notes |
| `read_scripts` | a sprite's scripts as text, with ids |
| `find_references` | where a variable / list / message / sprite / costume / sound is used, read or written, sent or received |
| `add_scripts`, `replace_script`, `delete_script` | change scripts (compiled and checked by `@minidev/sb3-dsl`) |
| `create_sprite`, `add_costume` | new sprite / costume / backdrop drawn as SVG (checked: no scripts, links, images or text) |
| `run_project` | runs the project for up to 10 s (keys, clicks) and reports positions, variables, lists, speech, clones |
| `update_plan` | checklist shown to the child |
| `save_project_notes` | notes stored as a Stage comment inside the `.sb3` |
| `ask_user` | ends the turn with a question |

Hint mode (`helpLevel: 'hint'`) offers only the tools that do not change the project.

## Few AI calls per request

Free plans allow only a few requests a day, so a turn aims at ONE model call:
- **Reply with the work:** `add_scripts` / `replace_script` take an optional `reply` (the message to the child).
  When every tool call of a response worked, with no warnings and no test run, the turn ends there.
- **Slips fixed on the fly** (no round trip): `if <...>` without `then`, an extra `end`, `-(x)`, `((x))`, a variable
  written as `[score v]` in a number slot, a menu choice written as `(wave)`, bare numbers `(0 - (x))`, and natural
  phrasings (`set direction to`, `when key (space v) pressed`, `wait (0.3)`). Each is reported as `fixed` once.
- **Scripts in the request:** a small project's scripts (with ids) come with the child's message, so no `read_scripts` step.
- **No bookkeeping-only steps:** plans only for big tasks and always together with work; notes only for bigger projects.
- **Argument names** models use by mistake (`script`, `target`...) are accepted; temperature 0.2 for steadier code.
- **Safety nets:** if a turn changed nothing but the model says "done", or its code was refused and it only answered in
  words, it is reminded once.
- Measured with `npm run bench:agent -w @minidev/compat-tests -- agnes <label>` (10 typical requests, see `bench/`).

## Memory

| Layer | Where |
|---|---|
| Project map, rebuilt every turn | `projectMap` in `@minidev/sb3-dsl` |
| What the child changed since the last turn | `diffProjects`, script by script |
| Conversation | `session.messages`; old turns are shrunk (map removed, long tool results replaced, thought signatures dropped), then summarized by the helper model when over `contextBudget` |
| Project notes | Stage comment `minidev-notes` (travels with the `.sb3`) |
| Child profile | not yet (phase 1, part 4: editor UI) |

## Providers under free-tier limits

`chatWithFallback` (in `@minidev/ai-providers`) tries the preset's models in order. A busy, slow or
missing model is skipped for 10 minutes; a model out of its daily quota until the quota resets; a
rate-limited model until its retry time. When every model is limited it waits (event `waiting`)
instead of failing, and it learns "N requests per minute" limits to space requests out.
Within a turn the same model is kept (Gemini thought signatures belong to it).

## Test runs without a screen

`createVmRunner` takes the VM class from outside. In Node there is no renderer, so touching, edge
bouncing and stage fencing do not work; the report warns the model not to "fix" those scripts.
The editor will run projects with a renderer.

## Tests

- `packages/agent/test`: the loop with a scripted fake model (auto/ask modes, undo, hand edits,
  tool errors, hint mode, failed requests, step limit, context compaction), SVG checks, notes.
- `packages/compat-tests/test/runner.test.js`: `run_project` on the official scratch-vm.
- `packages/compat-tests/test/live/agent.live.test.js`: two turns with real Gemini
  (`npm run test:live`, needs `GEMINI_API_KEY` in `.env`).
