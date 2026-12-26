import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NAMES, SCENES } from '../claude-code/hooks/scenes.ts'
import type { SceneName } from '../claude-code/hooks/scenes.ts'
import { NOTHING } from '../claude-code/hooks/lib/showing.ts'
import { statePath, writeState } from '../../cli/state.ts'

/**
 * The server as Codex runs it: a process of its own, a JSON message a line.
 * The scene is kept in a folder made for these tests, never in the person's own.
 */

const SERVER = fileURLToPath(new URL('./footer.ts', import.meta.url))
const SIGN = '  \u257a\u2501 C H A T S U B O \u2501\u2578   B A R   OPEN'
const SAG = '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'

/** What Codex 0.180.0 sends first, in its order; it goes on to `initialize` when the first is not known. */
const HELLO = [
  { id: 0, method: 'server/discover', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } },
  { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex-mcp-client', version: '0.180.0' } } },
  { method: 'notifications/initialized' },
  { id: 2, method: 'tools/list', params: { _meta: { progressToken: 0 } } },
]

const config = mkdtempSync(join(tmpdir(), 'clint-codex-'))
process.env.XDG_CONFIG_HOME = config
after(() => rmSync(config, { recursive: true, force: true }))

type Element = { type: string; props: Record<string, unknown>; children: (Element | string)[] }
type Reply = { jsonrpc: string; id: unknown; result?: any; error?: { code: number } }

/** Runs the server on some input until its end, and gives what it answered. */
function talk(input: string): Reply[] {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SERVER], {
    input,
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, CLINT_THEME: '', COLORFGBG: '' },
  })
  assert.deepEqual([status, stderr], [0, ''])

  return stdout.split('\n').filter(Boolean).map(line => JSON.parse(line))
}

const ask = (...messages: object[]): Reply[] =>
  talk(messages.map(message => `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`).join(''))

/** The footer for a session in this state, as Codex asks for it. */
function footer(state?: string): Element | null {
  const session = { account: {}, app: { ui_extensions_version: 1 }, thread: { id: 'one', agent: { state } } }
  const [reply] = ask({
    id: 3,
    method: 'resources/read',
    params: { uri: 'ui://clint/footer', _meta: { 'com.openai/codex-statusline-state': session } },
  })
  const [content, ...more] = reply?.result.contents
  assert.deepEqual(more, [])
  assert.equal(content.uri, 'ui://clint/footer')
  assert.equal(content.mimeType, 'application/json')

  return JSON.parse(content.text)
}

/** The text of each line of a footer, with plain spaces for the ones that stay. */
const textOf = (tree: Element | null): string[] =>
  (tree?.children ?? []).map(line => leavesOf(line).join('').replaceAll('\u00a0', ' '))
const leavesOf = (node: Element | string): string[] => (typeof node === 'string' ? [node] : node.children.flatMap(leavesOf))
const nodesOf = (node: Element | string): (Element | string)[] =>
  typeof node === 'string' ? [node] : [node, ...node.children.flatMap(nodesOf)]

test('it answers what Codex asks as it starts, and offers one footer', () => {
  const [unknown, hello, tools, ...more] = ask(...HELLO)

  assert.deepEqual([unknown?.id, unknown?.error?.code], [0, -32601])
  assert.equal(hello?.id, 1)
  assert.equal(hello?.result.protocolVersion, '2025-06-18')
  assert.deepEqual(hello?.result.capabilities, { tools: {}, resources: {} })
  assert.equal(tools?.id, 2)
  assert.equal(tools?.result.tools.length, 1)
  const [tool] = tools?.result.tools
  // The name is kept in a person's config once they pick it, so it has to stay.
  assert.equal(tool.name, 'scene')
  assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{ type: 'statusline', resourceUri: 'ui://clint/footer' }])
  assert.deepEqual(more, [])
})

test('nothing of it is offered to the model', () => {
  const [tools, resources, templates] = ask(
    { id: 1, method: 'tools/list' },
    { id: 2, method: 'resources/list' },
    { id: 3, method: 'resources/templates/list' },
  )

  assert.deepEqual(tools?.result.tools[0]._meta.ui.visibility, ['app'])
  assert.deepEqual(resources?.result, { resources: [] })
  assert.deepEqual(templates?.result, { resourceTemplates: [] })
})

test('chatsubo is the sign over its reflection, in its colors, and no color codes', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const tree = footer('ready')
  const [sign, reflection, ...more] = textOf(tree)

  assert.equal(sign, SIGN)
  assert.match(reflection ?? '', /^ {5}[ CHATSUBOREPN]+$/)
  assert.deepEqual(more, [])
  assert.match(JSON.stringify(tree), /"color":"#6b2f63","weight":"bold"/)
  assert.doesNotMatch(JSON.stringify(tree), /\\u001b|\[0/)
})

test('xmas is as many lights as fit a terminal of 80', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  const [wire, bulbs] = textOf(footer('ready'))

  assert.equal(wire, SAG.repeat(12))
  assert.equal(bulbs, '   \u25cf  '.repeat(12).trimEnd())
})

test('the scene\'s word shows while a turn runs, and only then', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const word = (state?: string) => (textOf(footer(state))[0] ?? '').slice(SIGN.length)

  for (const state of ['working', 'thinking', 'waiting']) {
    assert.match(word(state), /^ {3}\S.*\u2026$/)
    assert.ok(SCENES.chatsubo.doing.includes(word(state).trim().replace('\u2026', '')))
  }
  for (const state of ['starting', 'ready', undefined]) {
    assert.equal(word(state), '')
  }
})

test('with the words off the footer is the strip alone, while a turn runs too', () => {
  for (const scene of NAMES) {
    writeState({ scene, fall: 'normal', words: 'off' })
    const text = textOf(footer('working')).join('')

    assert.notEqual(text.trim(), '', scene)
    assert.doesNotMatch(text, /\u2026/, scene)
  }
})

test('every scene is a footer that Codex takes', () => {
  const shows = (scene: SceneName) => {
    writeState({ scene, fall: 'heavy' })
    const tree = footer('working')
    const nodes = tree ? nodesOf(tree) : []
    // Codex's limits: 256 elements and strings, 16 KiB of text, 64 KiB in all.
    assert.ok(nodes.length > 0 && nodes.length <= 256, `${scene}: ${nodes.length} nodes`)
    assert.ok(Buffer.byteLength(JSON.stringify(tree)) <= 64 * 1024, scene)
    assert.ok(Buffer.byteLength(tree ? leavesOf(tree).join('') : '') <= 16 * 1024, scene)
    for (const node of nodes) {
      if (typeof node === 'string') {
        // A plain space would be dropped at a line's start, and a line wrapped at it.
        assert.match(node, /^[^ \n\x1b]+$/, scene)
      } else if (node.type === 'col') {
        assert.deepEqual(node.props, { gap: 0 })
      } else {
        assert.equal(node.type, 'text')
        const { color, weight, maxLines, ...others } = node.props
        assert.deepEqual(others, {})
        assert.ok(maxLines === 1 || (/^#[0-9a-f]{6}$/.test(String(color)) && /^(normal|bold)$/.test(String(weight))))
      }
    }
    for (const line of textOf(tree)) {
      assert.ok(line.length <= 76, `${scene}: ${line.length} columns`)
    }
  }
  NAMES.forEach(shows)
})

test('no scene, or a state file that does not read as one, is an empty footer', () => {
  writeState(NOTHING)
  assert.equal(footer('working'), null)
  writeFileSync(statePath(), '{"scene": "tokyo"')
  assert.equal(footer('working'), null)
  rmSync(statePath())
  assert.equal(footer('working'), null)
})

test('what it cannot read it passes over, and goes on', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  const read = { jsonrpc: '2.0', id: 'a', method: 'resources/read' }
  const replies = talk(['not json', 'null', '7', '[]', '{}', JSON.stringify(read), JSON.stringify({ ...read, id: 'b', method: 'ping' })].join('\n') + '\n')

  assert.deepEqual(replies.map(({ id }) => id), ['a', 'b'])
  // With no session told, it is the strip alone.
  assert.equal(textOf(JSON.parse(replies[0]?.result.contents[0].text))[0], SAG.repeat(12))
  assert.deepEqual(replies[1]?.result, {})
})
