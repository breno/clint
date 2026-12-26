import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { resolved, showingOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Kept, Showing } from '../adapters/claude-code/hooks/lib/showing.ts'

/**
 * Where the scene is kept for every program that has no store of its own: one
 * small JSON file, `{"scene": "...", "fall": "..."}`, with `"words"` once
 * `clint words` has set them and `"idle"` once `clint idle` has. Whatever draws
 * reads it, and `clint scene` writes it, so a change shows wherever a scene is drawn.
 */
export function statePath(): string {
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')

  return join(config, 'clint', 'state.json')
}

/** What was picked. A file that is missing, or does not read as a scene, is no scene. */
export function readState(): Kept {
  try {
    return showingOf(JSON.parse(readFileSync(statePath(), 'utf8')))
  } catch {
    return showingOf(undefined)
  }
}

/** What shows at this moment: for `auto`, the scene that is due. */
export function readShowing(): Showing {
  return resolved(readState(), new Date())
}

/** The minutes with no key and no output after which the scene takes the whole screen under `clint wrap`; 0 for never. */
export function readIdle(): number {
  try {
    const { idle } = JSON.parse(readFileSync(statePath(), 'utf8')) as { idle?: unknown }

    return typeof idle === 'number' && idle > 0 ? idle : 0
  } catch {
    return 0
  }
}

/** Keeps what was picked. Written whole, then moved into place, so a reader never sees half of it. */
export function writeState(kept: Kept, idle = readIdle()): void {
  const path = statePath()
  mkdirSync(dirname(path), { recursive: true })
  const draft = `${path}.${process.pid}.tmp`
  writeFileSync(draft, `${JSON.stringify(idle > 0 ? { ...kept, idle } : kept)}\n`)
  renameSync(draft, path)
}
