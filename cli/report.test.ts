import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * The script that keeps an issue open while the weekly run fails, run as its
 * workflow runs it. The `gh` it calls is a stand-in that gives back the answers
 * a test wrote and writes down what it was asked to post, so nothing here
 * reaches GitHub.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const TITLE = 'The weekly run on the newest versions fails'
const scratch = mkdtempSync(join(tmpdir(), 'clint-report-'))

after(() => rmSync(scratch, { recursive: true, force: true }))

const GH = `#!/bin/sh
case "$*" in
  "api repos/o/r/actions/runs/7") cat "$ANSWERS/run" ;;
  "api repos/o/r/actions/runs/7/jobs?per_page=100") cat "$ANSWERS/jobs" ;;
  "api -X GET repos/o/r/issues -f state=open -f creator=github-actions[bot] "*) cat "$ANSWERS/issues" ;;
  issue*)
    printf 'gh %s\\n' "$*" >> "$ANSWERS/posted"
    case "$*" in *--body-file*) cat >> "$ANSWERS/posted" ;; esac ;;
  *) echo "not expected: gh $*" >&2; exit 1 ;;
esac
`
const WEEKLY = { event: 'schedule', path: '.github/workflows/agents.yml', conclusion: 'failure' }
const OPEN = { number: 12, title: TITLE }
const JOBS = [
  {
    name: 'Linux',
    conclusion: 'failure',
    steps: [
      { name: 'Install Codex', conclusion: 'success' },
      { name: 'OpenCode 2 with the plugin', conclusion: 'failure' },
      { name: '$(touch pwned) `touch pwned` @someone\n# Not a heading', conclusion: 'failure' },
    ],
  },
  { name: 'macOS', conclusion: 'cancelled', steps: [] },
]
const FAILED = `The weekly run on the newest version of each program failed. These are the steps that did, and the last lines of each say why:

    Linux: OpenCode 2 with the plugin
    Linux: $(touch pwned) \`touch pwned\` @someone # Not a heading
    macOS: no step failed, and the job ended as cancelled

https://github.com/o/r/actions/runs/7
`

let count = 0
/** Runs the script on run 7, and gives back what it posted and what it said. */
function report(run: object, issues: object[], env: Record<string, string> = {}): { posted: string; said: string } {
  const folder = join(scratch, String(count++))
  mkdirSync(join(folder, 'bin'), { recursive: true })
  writeFileSync(join(folder, 'bin', 'gh'), GH, { mode: 0o755 })
  for (const [name, answer] of Object.entries({ run, issues, jobs: { jobs: JOBS } })) {
    writeFileSync(join(folder, name), JSON.stringify(answer))
  }
  const { status, stdout, stderr } = spawnSync(join(REPO, '.github', 'report.sh'), [], {
    cwd: folder,
    env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}`, ANSWERS: folder, GH_REPO: 'o/r', RUN_ID: '7', ...env },
    encoding: 'utf8',
  })
  assert.equal(status, 0, stderr)
  assert.ok(!existsSync(join(folder, 'pwned')), 'a name from the run was run')
  const posted = join(folder, 'posted')

  return { posted: existsSync(posted) ? readFileSync(posted, 'utf8') : '', said: stdout }
}

test('a weekly run that failed opens an issue that names the steps, as plain text', () => {
  // Someone else's issue of the same name never comes back from GitHub, and a pull request does not count.
  const { posted } = report(WEEKLY, [{ number: 3, title: 'Another' }, { ...OPEN, pull_request: {} }])
  assert.equal(posted, `gh issue create --title ${TITLE} --body-file -\n${FAILED}`)
})

test('the next that fails adds a comment, and no second issue', () => {
  assert.equal(report(WEEKLY, [OPEN]).posted, `gh issue comment 12 --body-file -\n${FAILED}`)
})

test('one that passes comments and closes the issue, and does nothing where none is open', () => {
  const passed = { ...WEEKLY, conclusion: 'success' }
  assert.equal(
    report(passed, [OPEN]).posted,
    'gh issue comment 12 --body-file -\nThe weekly run passes again: https://github.com/o/r/actions/runs/7\ngh issue close 12\n',
  )
  assert.equal(report(passed, []).posted, '')
})

test('a run that was not the weekly one, or was cancelled, posts nothing', () => {
  assert.equal(report({ ...WEEKLY, event: 'push' }, []).posted, '')
  assert.equal(report({ ...WEEKLY, path: '.github/workflows/tests.yml' }, []).posted, '')
  assert.equal(report({ ...WEEKLY, conclusion: 'cancelled' }, [OPEN]).posted, '')
})

test('a dry run prints the issue and posts nothing, for any run', () => {
  for (const event of ['schedule', 'push']) {
    const { posted, said } = report({ ...WEEKLY, event }, [], { DRY_RUN: 'true' })
    assert.equal(posted, '')
    assert.ok(said.includes(`gh issue create --title ${TITLE}`) && said.endsWith(FAILED), said)
  }
  assert.equal(report({ ...WEEKLY, conclusion: 'success' }, [OPEN], { DRY_RUN: 'true' }).posted, '')
})

test('the workflow listens to the agents workflow by the name it has', () => {
  const read = (name: string) => readFileSync(join(REPO, '.github', 'workflows', name), 'utf8')
  const name = /^name: (.+)$/m.exec(read('agents.yml'))?.[1]
  assert.ok(name && read('report.yml').includes(`workflows: ['${name}']`), name)
})
