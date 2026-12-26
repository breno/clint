import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isWorkingIn1, isWorkingIn2 } from './turn'
import type { One, Two } from './turn'

/** OpenCode 1 with one session, `a`, and what it has to ask the person. */
function one(name: string, id: string, type: string | undefined, asks: { permission?: number; question?: number } = {}): One {
  const session = {
    status: (of: string) => (of === 'a' && type !== undefined ? { type } : undefined),
    permission: () => Array.from({ length: asks.permission ?? 0 }),
    question: () => Array.from({ length: asks.question ?? 0 }),
  }

  return { route: { current: { name, params: { sessionID: id } } }, state: { session } }
}

/** OpenCode 2 with one session, `a`. What it asks is not known until it has been read once. */
function two(type: string, id: string | undefined, status: string, asks: { permission?: number; form?: number } = {}): Two {
  const list = (count?: number) => () => (count === undefined ? undefined : Array.from({ length: count }))

  return {
    ui: { router: { current: () => (id === undefined ? { type } : { type, sessionID: id }) } },
    data: {
      session: {
        status: of => (of === 'a' ? status : 'idle'),
        permission: { list: list(asks.permission) },
        form: { list: list(asks.form) },
      },
    },
  }
}

test('OpenCode 1 works while the session on screen is busy, or tries again', () => {
  assert.equal(isWorkingIn1(one('session', 'a', 'busy')), true)
  assert.equal(isWorkingIn1(one('session', 'a', 'retry')), true)
  assert.equal(isWorkingIn1(one('session', 'a', 'idle')), false)
  assert.equal(isWorkingIn1(one('session', 'a', undefined)), false)
  // Another session's turn, and a screen that shows none.
  assert.equal(isWorkingIn1(one('session', 'b', 'busy')), false)
  assert.equal(isWorkingIn1({ ...one('session', 'a', 'busy'), route: { current: { name: 'home' } } }), false)
})

test('OpenCode 2 works while the session on screen runs', () => {
  assert.equal(isWorkingIn2(two('session', 'a', 'running')), true)
  assert.equal(isWorkingIn2(two('session', 'a', 'running', { permission: 0, form: 0 })), true)
  assert.equal(isWorkingIn2(two('session', 'a', 'idle')), false)
  assert.equal(isWorkingIn2(two('session', 'b', 'running')), false)
  assert.equal(isWorkingIn2(two('home', undefined, 'running')), false)
})

test('a turn that has stopped to ask the person something waits, and does not work', () => {
  assert.equal(isWorkingIn1(one('session', 'a', 'busy', { permission: 1 })), false)
  assert.equal(isWorkingIn1(one('session', 'a', 'busy', { question: 1 })), false)
  assert.equal(isWorkingIn2(two('session', 'a', 'running', { permission: 1 })), false)
  assert.equal(isWorkingIn2(two('session', 'a', 'running', { form: 1 })), false)
})
