import { isDarkBy } from '../../cli/probe.ts'
import { readShowing } from '../../cli/state.ts'
import { statusOf } from '../agy/strip.ts'

/**
 * Codex's custom footer: `codex mcp add clint -- node footer.ts`, then picked
 * with `/statusline`. Codex runs it as an MCP server, one JSON message a line
 * on stdin and stdout, and reads the footer from it about once a second, with
 * the session's state in the request. The answer is the strip of the scene
 * that is showing and, while a turn runs, its word; nothing for no scene.
 *
 * What Codex wants of a footer is in the guide it ships:
 * https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/skills/src/assets/samples/create-statusline/SKILL.md
 */

const FOOTER = 'ui://clint/footer'
/** What Codex finds the footer by. `/statusline` shows the title. */
const TOOL = {
  name: 'scene',
  title: 'clint',
  description: "Draws clint's scene in the footer. There is nothing to call.",
  inputSchema: { type: 'object', properties: {} },
  _meta: {
    'openai/ui': { entrypoints: [{ type: 'statusline', resourceUri: FOOTER }] },
    // Not for the model, so its description costs no tokens.
    ui: { visibility: ['app'] },
  },
}

/** Codex does not say how wide the footer is. This fits a terminal of 80, inside Codex's margins. */
const COLUMNS = 76
/** The states in which a turn is running. */
const WORKING = ['working', 'thinking', 'waiting']

/** What is read of the session Codex sends along; any of it may be missing. */
type Session = { thread?: { id?: unknown; agent?: { state?: unknown } } }
type Request = {
  id?: unknown
  method?: unknown
  params?: { _meta?: { 'com.openai/codex-statusline-state'?: Session } }
}
/** An element of Codex's footer, or plain text. */
type Element = { type: string; props: Record<string, unknown>; children: (Element | string)[] }

/** A run of text in one color: the codes the strip is drawn with, which Codex does not take, and what follows them. */
const RUN = /(?:\x1b\[0(;1)?(?:;38;2;(\d+);(\d+);(\d+))?m)?([^\x1b]*)/g

/** One line of the strip. On a terminal too narrow for it, Codex cuts it short. */
function lineOf(line: string): Element {
  const children: Element['children'] = []
  for (const [, bold, red, green, blue, run] of line.matchAll(RUN)) {
    if (!run) {
      continue
    }
    // Codex takes a run of spaces for one, and wraps a line at them: these ones stay.
    const text = run.replaceAll(' ', '\u00a0')
    if (red === undefined) {
      children.push(text)
      continue
    }
    const color = [red, green, blue].map(part => Number(part).toString(16).padStart(2, '0')).join('')
    children.push({ type: 'text', props: { color: `#${color}`, weight: bold ? 'bold' : 'normal' }, children: [text] })
  }

  return { type: 'text', props: { maxLines: 1 }, children }
}

function footerOf({ thread }: Session): Element | null {
  const strip = statusOf({
    showing: readShowing(),
    columns: COLUMNS,
    ms: Date.now(),
    isDark: isDarkBy(process.env, undefined),
    isWorking: WORKING.includes(String(thread?.agent?.state)),
    conversation: String(thread?.id ?? ''),
  })

  return strip === '' ? null : { type: 'col', props: { gap: 0 }, children: strip.split('\n').map(lineOf) }
}

/** The answer to a request, or nothing for one that is not known here. */
function resultOf({ method, params }: Request): unknown {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'clint', version: '1' },
      }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools: [TOOL] }
    // The footer is left out of these, which the model can ask for.
    case 'resources/list':
      return { resources: [] }
    case 'resources/templates/list':
      return { resourceTemplates: [] }
    case 'resources/read': {
      const footer = footerOf(params?._meta?.['com.openai/codex-statusline-state'] ?? {})

      return { contents: [{ uri: FOOTER, mimeType: 'application/json', text: JSON.stringify(footer) }] }
    }
  }
}

function answer(line: string): void {
  let request: Request | null
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  // Without an id it is news, not a question.
  if (request?.id === undefined || request.method === undefined) {
    return
  }
  const result = resultOf(request)
  const reply = result ? { result } : { error: { code: -32601, message: 'Method not found' } }
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: request.id, ...reply })}\n`)
}

// Codex may stop listening before an answer is written.
process.stdout.on('error', () => {})

let rest = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', piece => {
  const lines = `${rest}${piece}`.split('\n')
  rest = lines.pop() ?? ''
  lines.forEach(answer)
})
