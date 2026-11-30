# Third-party notices

MiniDev is licensed under the GNU General Public License v3.0 (see `LICENSE`).

## TurboWarp scratch-gui

`packages/editor` is a copy of [TurboWarp/scratch-gui](https://github.com/TurboWarp/scratch-gui), modified for MiniDev.

- Upstream branch: `develop`
- Upstream commit: `9b2be3c0e086980eebf7e0799697298569706a3d` (imported 2026-11-28)
- TurboWarp's modifications are licensed under GPL-3.0.
- The original scratch-gui code is © Massachusetts Institute of Technology, BSD-3-Clause; its license text is kept in `packages/editor/README.md`.

MiniDev changes are marked with `MiniDev:` comments or live in `packages/editor/src/lib/minidev/`.
To find them: `grep -rn "MiniDev" packages/editor/src`.

## Scratch trademarks

The Scratch name, logo, Scratch Cat, Gobo, Pico, Nano, Tera and Giga are trademarks of MIT
(see `packages/editor/TRADEMARK`). MiniDev is not affiliated with Scratch, the Scratch Team,
or the Scratch Foundation, and does not use these marks for its own branding.

## Test-only dependencies

`packages/compat-tests` uses the official `@scratch/scratch-vm` and `@scratch/scratch-storage`
(AGPL-3.0-only) and `scratch-parser` to check `.sb3` compatibility. They are development
dependencies only and are not shipped in the web app or the desktop app.

## Assets

- `assets/brand/logo.svg`, the generated icons and the default sprite TeRa (bunny-hood girl, PNG frames drawn with an image model from MiniDev's own design sheet)
  (`packages/editor/src/lib/default-project/tera-*.svg`) are original MiniDev artwork.
