/**
 * Whether the session on screen has a turn running. One that has stopped to
 * ask the person something is waiting for them, not working. Each line of
 * OpenCode is asked in its own way, and the types name only what is read of it.
 */

/** What is read of OpenCode 1. */
export type One = {
  route: { current: { name: string; params?: Record<string, unknown> } }
  state: {
    session: {
      status: (id: string) => { type: string } | undefined
      permission: (id: string) => readonly unknown[]
      question: (id: string) => readonly unknown[]
    }
  }
}

/** What is read of OpenCode 2. */
export type Two = {
  ui: { router: { current: () => { type: string; sessionID?: string } } }
  data: {
    session: {
      status: (id: string) => string
      permission: { list: (id: string) => readonly unknown[] | undefined }
      form: { list: (id: string) => readonly unknown[] | undefined }
    }
  }
}

export function isWorkingIn1({ route, state: { session } }: One): boolean {
  const { name, params } = route.current
  const id = params?.sessionID
  if (name !== 'session' || typeof id !== 'string') {
    return false
  }

  return (
    (session.status(id)?.type ?? 'idle') !== 'idle' &&
    session.permission(id).length === 0 &&
    session.question(id).length === 0
  )
}

export function isWorkingIn2({ ui, data: { session } }: Two): boolean {
  const { type, sessionID: id } = ui.router.current()
  if (type !== 'session' || id === undefined) {
    return false
  }

  return session.status(id) === 'running' && !session.permission.list(id)?.length && !session.form.list(id)?.length
}
