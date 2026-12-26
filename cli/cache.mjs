/**
 * Keeps Node's compiled copies of clint's own files, so that a start does not
 * strip the types from each of them again, nor hold in memory what does that.
 * The launcher loads this first. It is plain JavaScript so that it needs none
 * of that itself.
 */
import { mkdirSync, statSync } from 'node:fs'
import { enableCompileCache, flushCompileCache } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** A wrapper that is killed writes nothing on its way out, so it writes this soon after it starts. */
const FLUSH_MS = 2000

const folder = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'clint')
try {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const { uid, mode } = statSync(folder)
  // The folder holds code that will be run: so only one that is this person's, and that nobody else can write to.
  if (uid === process.getuid?.() && (mode & 0o022) === 0) {
    enableCompileCache(folder)
    setTimeout(flushCompileCache, FLUSH_MS).unref()
  }
} catch {
  // Without it clint starts as it always did.
}
