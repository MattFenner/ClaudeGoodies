export type AskOption = { label: string; description?: string }

export type AskQuestion = {
  question: string
  header?: string
  options: AskOption[]
  multiSelect?: boolean
}

export type AskAnswer = { selected: string[]; other: string }

/** The ask waiting for answers: its tool call, questions, the answers so far and the page shown. */
export type PendingAsk = {
  toolUseId: string
  questions: AskQuestion[]
  answers: AskAnswer[]
  page: number
}

declare module 'claude-code' {
  interface PluginState {
    'ask-plus': { pending: Shaped<PendingAsk | null> }
  }
}
