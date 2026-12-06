import type { On, PromptOrigin } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { formatAnswers, parseQuestions } from '../hooks/register'

const TOOL = 'mcp__ask-plus__ask'
const ID = 'toolu_test'

const options = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ label: `Option ${i + 1}`, description: `About ${i + 1}` }))

// Six questions and twelve options: past the built-in tool's limits.
const QUESTIONS = [
  { question: 'Pick one?', header: 'Single', options: options(12) },
  { question: 'Pick some?', header: 'Multi', options: options(3), multiSelect: true },
  ...Array.from({ length: 4 }, (_, i) => ({ question: `Filler ${i + 1}?`, options: options(2) })),
]

/** The tool call's own row, as the transcript asks the plugins for it. */
const rowOf = (tool: string, id: string) =>
  ({
    plugin: 'ask-plus',
    component: 'ToolUse',
    requestId: id,
    props: {
      tool_use_id: id,
      tool,
      input: { questions: QUESTIONS },
      isRunning: true,
      isErrored: false,
      isInterrupted: false,
    },
  }) as const

/** Stands for the engine's own drawing of a tool row. */
function engineRow(on: On) {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
}

/** Stands for the session taking prompts: records each one's text. */
function promptBox(on: On) {
  const sent: { text: string; context: readonly string[] }[] = []
  // Beneath the plugin's own hook: what arrives here is what reaches the model.
  on('prompt.submit', ($, e) => {
    sent.push({ text: e.text, context: e.context ?? [] })
    return { text: e.text }
  })
  return sent
}

/** Asks the questions; the call returns at once and leaves the form up. */
async function startAsk($: Engine, on: On) {
  engineRow(on)
  const sent = promptBox(on)
  const ran = await $.tool.call({ tool: TOOL, tool_use_id: ID, questions: QUESTIONS } as never)
  return { ran, sent }
}

test('parseQuestions_ValidInput_ReturnsQuestions', () => {
  expect(parseQuestions({ questions: QUESTIONS })).toEqual(QUESTIONS)
})

test('parseQuestions_TooManyOptions_ReturnsError', () => {
  const bad = { questions: [{ question: 'Q?', options: options(13) }] }
  expect(parseQuestions(bad)).toBe('question 1 must have 2-12 options')
})

test('parseQuestions_DuplicateLabels_ReturnsError', () => {
  const bad = { questions: [{ question: 'Q?', options: [{ label: 'A' }, { label: 'A' }] }] }
  expect(parseQuestions(bad)).toBe('question 1 has duplicate option labels')
})

test('formatAnswers_MixedAnswers_ListsEachQuestion', () => {
  const text = formatAnswers(QUESTIONS.slice(0, 2), [
    { selected: [], other: 'my own' },
    { selected: ['Option 1', 'Option 3'], other: '' },
  ])
  expect(text).toBe(
    [
      'The user answered:',
      '1. [Single] Pick one?',
      '   → Other: my own',
      '2. [Multi] Pick some?',
      '   → Option 1; Option 3',
    ].join('\n'),
  )
})

test('ask_Called_ReturnsAtOnceAndEndsTurn', async ($, on) => {
  const { ran } = await startAsk($, on)

  expect(ran).toEqual({
    result:
      'An interactive form with 6 questions is now shown to the user. Their answers will arrive as the user submits them.',
    isEnd: true,
  })
})

test('ask_UserAnswersInline_SendsAnswersAsPrompt', async ($, on) => {
  const session = mock.session(on)
  const { sent } = await startAsk($, on)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...rowOf(TOOL, ID), surface })
    // The engine's own row stays, with the form under it.
    expect((await ui.find({ type: 'Text', text: /engine row/ }))?.text).toBe('engine row')
    expect(await ui.find({ key: 'opt-0-11' })).toBeDefined()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...rowOf(TOOL, ID), surface: 'desktop' })
  // Question 1: single select, the 12th option; it moves on by itself.
  await ui.press({ key: 'opt-0-11' })
  // Question 2: multi select two, then Next.
  await ui.press({ key: 'opt-1-0' })
  await ui.press({ key: 'opt-1-2' })
  await ui.press({ key: 'next' })
  // Question 3: free text under Other.
  await ui.input({ key: 'other-2', text: 'something else' })
  await ui.press({ key: 'submit' })

  // The turn is started by a short prompt; the answers travel in their own row.
  expect(sent.map(s => s.text)).toEqual(['Answered the questions.'])
  // The answers go in a row of their own, ahead of the short prompt.
  const rows = session.appended()
  expect(rows).toHaveLength(1)
  expect(JSON.stringify(rows[0])).toContain('The user answered:')
  expect(JSON.stringify(rows[0])).toContain('1. [Single] Pick one?')
  expect(JSON.stringify(rows[0])).toContain('→ Other: something else')
  // The form is gone once submitted.
  expect(await ui.find({ key: 'opt-0-0' })).toBeUndefined()
  await ui.unmount()
})

/** The prompt row as the transcript asks the plugins for it. */
const promptRow = (origin: PromptOrigin, text: string) =>
  ({
    plugin: 'ask-plus',
    component: 'UserMessage',
    requestId: 'row_prompt',
    props: { text, origin, isExpanded: false },
  }) as const

test('render_SubmittedPrompt_DrawsShortNote', async ($, on) => {
  engineRow(on)
  const row = promptRow({ kind: 'plugin', name: 'ask-plus', asUser: true }, 'Answered the questions.')

  const ui = await $.ui.mount({ ...row, surface: 'desktop' })

  expect((await ui.find({ type: 'Text' }))?.text).toBe('The user submitted their answers.')
  expect(await ui.find({ type: 'Text', text: /engine row/ })).toBeUndefined()
  await ui.unmount()
})

test('render_OtherPrompts_LeftAlone', async ($, on) => {
  engineRow(on)
  const typed = promptRow({ kind: 'composer' }, 'Answered the questions.')
  const other = promptRow({ kind: 'plugin', name: 'ask-plus', asUser: true }, 'Something else.')

  for (const row of [typed, other]) {
    const ui = await $.ui.mount({ ...row, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /engine row/ }))?.text).toBe('engine row')
    await ui.unmount()
  }
})

test('ask_UserCancels_RemovesFormAndSendsNothing', async ($, on) => {
  const { sent } = await startAsk($, on)

  const ui = await $.ui.mount({ ...rowOf(TOOL, ID), surface: 'terminal' })
  await ui.press({ key: 'cancel' })

  expect(sent).toEqual([])
  expect(await ui.find({ key: 'opt-0-0' })).toBeUndefined()
  await ui.unmount()
})

test('ask_AskedAgain_NewFormReplacesOld', async ($, on) => {
  await startAsk($, on)

  await $.tool.call({ tool: TOOL, tool_use_id: 'toolu_new', questions: QUESTIONS } as never)

  const old = await $.ui.mount({ ...rowOf(TOOL, ID), surface: 'desktop' })
  expect(await old.find({ key: 'opt-0-0' })).toBeUndefined()
  await old.unmount()
  const fresh = await $.ui.mount({ ...rowOf(TOOL, 'toolu_new'), surface: 'desktop' })
  expect(await fresh.find({ key: 'opt-0-0' })).toBeDefined()
  await fresh.unmount()
})

test('render_OtherToolRow_LeftAlone', async ($, on) => {
  await startAsk($, on)

  const ui = await $.ui.mount({ ...rowOf('Bash', 'toolu_other'), surface: 'desktop' })
  expect(await ui.find({ key: 'opt-0-0' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /engine row/ }))?.text).toBe('engine row')
  await ui.unmount()
})

test('ask_InvalidInput_ReturnsError', async $ => {
  const ran = await $.tool.call({ tool: TOOL, questions: [] } as never)

  expect(ran.isError).toBe(true)
  expect(ran.text).toBe('Invalid input: questions must be an array of 1-10 questions')
})
