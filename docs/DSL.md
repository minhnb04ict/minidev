# MiniDev DSL (`@minidev/sb3-dsl`)

The text language the AI assistant uses to read and write Scratch blocks. Children never see it:
they see the blocks in the editor (in Vietnamese). The syntax follows **scratchblocks** (English),
which language models already know from the Scratch forums and wiki.

## Scripts

```
when flag clicked
set [score v] to (0)
forever
  if <touching (edge v)?> then
    turn right (180) degrees
  else
    move (10) steps
  end
end

when I receive [win v]
say [You win!] for (2) seconds
```

- One block per line. Indentation is optional.
- C blocks (`repeat`, `forever`, `if`, `repeat until`) end with `end`; `else` splits `if`.
- A blank line or a hat block (`when ...`) starts a new script. `//` starts a comment line.
- A missing `end` at the end of a script is closed automatically, with a warning.

## Arguments

| Write | Meaning |
|---|---|
| `(10)` | number |
| `[hello]` | text (use `\]` and `\\` inside) |
| `[#ff0000]` | color |
| `(x position)`, `((a) + (b))` | reporter block in a slot |
| `(score)` | variable or list reporter (by name) |
| `<mouse down?>`, `<<a> and <b>>` | boolean block |
| `(edge v)` | dropdown that can also hold a reporter (menu) |
| `[score v]` | dropdown field (variable, list, effect, key...) |

`<` and `>` with a space around them are the less/greater operators: `<(score) > (9)>`.

Special menu values: `random position`, `mouse-pointer`, `edge`, `myself`, `Stage`.

## What the compiler checks

- Only blocks in the catalog (`src/catalog.js`) can be written; all exist in vanilla Scratch 3.
- Costume, sound, backdrop and sprite names must exist in the project; the error lists the allowed names.
- Dropdowns with fixed options (effects, keys, rotation style...) must use a valid option.
- Sprite-only blocks (motion, say, clones...) are refused on the Stage, and Stage-only blocks in sprites.
- Variables, lists and broadcast messages named in dropdowns are created automatically (for all sprites).
  A reporter `(name)` must name an existing or created variable/list.
- Nothing may follow a cap block (`forever`, `stop [all v]`, `delete this clone`).
- Errors give the line number and suggest similar blocks, so an AI can fix its own mistakes.

## API

```js
import {compile, decompile, readScripts, writeScripts, deleteScript, contextFromProject,
    validateProject, blockReference} from '@minidev/sb3-dsl';

readScripts(project, 'Robot');            // [{id, text, x, y, supported}]
writeScripts(project, 'Robot', text, {mode: 'append' | 'replace-all' | 'replace', scriptId});
// -> {ok, errors, warnings, project, topLevelIds, created}; the input project is not changed
validateProject(project);                 // blocks/extensions vanilla Scratch lacks
blockReference();                         // every block, as text for an AI prompt
```

## Custom blocks (My Blocks)

```
define nhảy (độ cao) <nhanh>              // (name) = number/text input, <name> = boolean input
change y by (độ cao)                      // inside the definition the inputs are argument reporters
define vẽ hình vuông (cạnh) run without screen refresh

when flag clicked
nhảy (30) <key (space v) pressed?>        // a call; it may come before or after the definition
```

Compiled to the real Scratch blocks (`procedures_definition` → `procedures_prototype` with proccode
`nhảy %s %b`, argument ids/names/defaults and warp; `procedures_call` with the same proccode and ids).
Custom blocks belong to one sprite. Checks: unknown calls (the error lists the sprite's custom blocks),
a name defined twice or already a Scratch block, a number/text input in a `<...>` slot. Rewriting a
definition with the same name and inputs keeps its input ids, so other scripts' calls keep working;
renaming it returns a `FIX NOW` warning naming the scripts whose calls must change; deleting a
definition that is still called is refused.

## Project checks

`checkProject(project)` lists likely mistakes: a message sent that no script receives, a "when I receive"
that nothing sends, a variable that is used but never set or changed, a custom block never used, a call to
a custom block that no longer exists. `writeScripts` returns the new ones (not those the project already
had) in `warnings`, so the agent fixes what it just broke.

## Not supported yet

The Music / Video Sensing / Text to Speech / Translate extensions and
hardware extensions. Scripts that use them are read with `// unsupported block` lines and marked
`supported: false`, so the agent leaves them alone.

Known ambiguity (same as scratchblocks): a text ending in `" v"`, such as `[press v]`, is read as a dropdown.

## Tests

- `packages/sb3-dsl/test`: tokenizer, every catalog block round-trips, error messages, project helpers.
- `packages/compat-tests/test/dsl-vanilla.test.js`: DSL programs are saved as `.sb3`, checked with
  `scratch-parser`, and run on the official `scratch-vm` with their results checked.
