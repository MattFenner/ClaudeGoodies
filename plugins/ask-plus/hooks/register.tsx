import { atom, read, update } from "claude-code";
import type { Register, ToolCallResult } from "claude-code";

import type { AskAnswer, AskQuestion } from "../types";

const TOOL = "ask";
const FULL_TOOL = "mcp__ask-plus__ask";
// The short prompt Submit sends to start the turn that reads the answers; its row is hidden.
const SUBMITTED_TEXT = "Answered the questions.";
const MAX_QUESTIONS = 10;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 12;

// Bump the shape when PendingAsk changes: an older stored value is then ignored.
const pending = atom({ plugin: "ask-plus", key: "pending" } as const, null, {
  shape: "pending-2",
});

const DESCRIPTION = `Show the user one or more multiple-choice questions in a form under this tool call. The call returns at once; the user's answers arrive later as their next message.

Like AskUserQuestion, but with higher limits: 1-${MAX_QUESTIONS} questions, each with ${MIN_OPTIONS}-${MAX_OPTIONS} options. Use it instead of AskUserQuestion when you need more than 4 questions or more than 4 options for a question.

- Each question is shown on its own page; the user can go back and change answers before submitting.
- Every question also gets a free-text "Other" box automatically: do not add an "Other" option yourself.
- Set multiSelect when options are not mutually exclusive.
- If you recommend an option, put it first and end its label with "(Recommended)".
- After calling it, end your turn: do not guess the answers or carry on with the work they decide.
- Unanswered questions come back as "(no answer)". If the user cancels the form, no answers come.`;

const INPUT_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      minItems: 1,
      maxItems: MAX_QUESTIONS,
      description: `Questions to ask (1-${MAX_QUESTIONS}).`,
      items: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "The complete question, ending with a question mark.",
          },
          header: {
            type: "string",
            description:
              'Very short chip label for the question (max 16 chars), e.g. "Library".',
          },
          options: {
            type: "array",
            minItems: MIN_OPTIONS,
            maxItems: MAX_OPTIONS,
            description: `The choices (${MIN_OPTIONS}-${MAX_OPTIONS}). No "Other" option: one is added automatically.`,
            items: {
              type: "object",
              properties: {
                label: {
                  type: "string",
                  description: "Concise option text (1-6 words).",
                },
                description: {
                  type: "string",
                  description:
                    "What choosing this option means, or its trade-offs.",
                },
              },
              required: ["label"],
              additionalProperties: false,
            },
          },
          multiSelect: {
            type: "boolean",
            description: "Allow selecting several options.",
          },
        },
        required: ["question", "options"],
        additionalProperties: false,
      },
    },
  },
  required: ["questions"],
  additionalProperties: false,
};

/** Checks the model's input beyond what the schema enforces; returns an error message or the questions. */
export function parseQuestions(input: unknown): AskQuestion[] | string {
  const questions = (input as { questions?: unknown })?.questions;
  if (
    !Array.isArray(questions) ||
    questions.length < 1 ||
    questions.length > MAX_QUESTIONS
  ) {
    return `questions must be an array of 1-${MAX_QUESTIONS} questions`;
  }
  for (const [i, q] of questions.entries()) {
    if (typeof q?.question !== "string" || q.question.trim() === "") {
      return `question ${i + 1} has no question text`;
    }
    if (
      !Array.isArray(q.options) ||
      q.options.length < MIN_OPTIONS ||
      q.options.length > MAX_OPTIONS
    ) {
      return `question ${i + 1} must have ${MIN_OPTIONS}-${MAX_OPTIONS} options`;
    }
    const labels = q.options.map((o: { label?: unknown }) => o?.label);
    if (labels.some((l: unknown) => typeof l !== "string" || l.trim() === "")) {
      return `question ${i + 1} has an option with no label`;
    }
    if (new Set(labels).size !== labels.length) {
      return `question ${i + 1} has duplicate option labels`;
    }
  }
  return questions as AskQuestion[];
}

/** The text the model reads back. */
export function formatAnswers(
  questions: AskQuestion[],
  answers: AskAnswer[],
): string {
  const lines = ["The user answered:"];
  questions.forEach((q, i) => {
    const a = answers[i] ?? { selected: [], other: "" };
    const parts = [...a.selected];
    if (a.other.trim() !== "") parts.push(`Other: ${a.other.trim()}`);
    const header = q.header ? `[${q.header}] ` : "";
    lines.push(`${i + 1}. ${header}${q.question}`);
    lines.push(`   → ${parts.length > 0 ? parts.join("; ") : "(no answer)"}`);
  });
  return lines.join("\n");
}

function emptyAnswers(questions: AskQuestion[]): AskAnswer[] {
  return questions.map(() => ({ selected: [], other: "" }));
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    await $.tool.register({
      name: TOOL,
      title: "Ask (extended)",
      description: DESCRIPTION,
      inputSchema: INPUT_SCHEMA,
      isDeferred: true,
      isReadOnly: true,
      searchHint: "ask user questions multiple choice options form",
      whenToUse:
        "Asking the user multiple-choice questions when AskUserQuestion limits (4 questions, 4 options) are too small.",
    });

    return next(e);
  });

  // The tool's body. It returns at once and leaves the form up: the desktop app cuts off a
  // tool.run hook after 10 seconds, so nothing here waits for the person. Submit sends the
  // answers as their next prompt instead.
  on("tool.run", { tool: "mcp__ask-plus__ask" }, async ($, e) => {
    const questions = parseQuestions(e);
    if (typeof questions === "string")
      return { deny: `Invalid input: ${questions}` };

    // A newer ask replaces an older form that was never answered.
    await update($, pending, () => ({
      toolUseId: e.tool_use_id,
      questions,
      answers: emptyAnswers(questions),
      page: 0,
    }));

    const count = questions.length;
    return {
      result: `An interactive form with ${count} question${count === 1 ? "" : "s"} is now shown to the user. Their answers will arrive as the user submits them.`,
      isEnd: true
    } as ToolCallResult<'mcp__ask-plus__ask'>;
  });

  // Hides the short prompt Submit sends: the answers reach the model through their own row,
  // and the prompt only starts the turn. Only the drawing changes, not what the model reads.
  on("ui.render", { component: "UserMessage" }, async ($, e, next) => {
    const { origin, text } = e.props;
    if (
      origin.kind !== "plugin" ||
      origin.name !== "ask-plus" ||
      text !== SUBMITTED_TEXT
    ) {
      return next(e);
    }
    const { Box, Text } = $.ui.resolve(e);

    return <Box>
      <Text dimColor>The user submitted their answers.</Text>
    </Box>;
  });

  // The form, drawn under the tool call's own row until it is submitted or cancelled.
  on("ui.render", { component: "ToolUse" }, async ($, e, next) => {
    const row = await next(e);
    if (e.props.tool !== FULL_TOOL) return row;
    const ask = await read($, pending);
    if (ask === null || ask.toolUseId !== e.props.tool_use_id) return row;

    const { Box, Text, Button, Input } = $.ui.resolve(e);
    const { questions, answers, page } = ask;
    const q = questions[page];
    const a = answers[page];
    if (q === undefined || a === undefined) return row;
    const isLast = page === questions.length - 1;

    const setAnswer = (fn: (a: AskAnswer) => AskAnswer) =>
      update($, pending, (p) =>
        p === null
          ? p
          : {
              ...p,
              answers: p.answers.map((x, i) => (i === p.page ? fn(x) : x)),
            },
      );
    const goTo = (to: number) =>
      update($, pending, (p) =>
        p === null
          ? p
          : { ...p, page: Math.max(0, Math.min(p.questions.length - 1, to)) },
      );
    const submit = async () => {
      const latest = (await read($, pending)) ?? ask;
      await update($, pending, () => null);
      // The answers go to the model as a row the person does not see as typed; the short
      // prompt that follows starts the turn that reads it.
      await $.session.append({
        message: {
          type: "user",
          content: [
            {
              type: "text",
              text: formatAnswers(latest.questions, latest.answers),
            },
          ],
        },
      });
      await $.prompt.submit({ text: SUBMITTED_TEXT, asUser: true });
    };

    const pick = async (label: string) => {
      if (q.multiSelect) {
        await setAnswer((x) => ({
          ...x,
          selected: x.selected.includes(label)
            ? x.selected.filter((l) => l !== label)
            : [...x.selected, label],
        }));
        return;
      }
      await setAnswer(() => ({ selected: [label], other: "" }));
      if (isLast) await submit();
      else await goTo(page + 1);
    };

    const mark = (label: string) => {
      const isChosen = a.selected.includes(label);
      if (q.multiSelect) return isChosen ? "[x]" : "[ ]";
      return isChosen ? "(•)" : "( )";
    };

    return (
      <Box flexDirection="column">
        {row}
        <Box flexDirection="column" gap={1} borderStyle="round" paddingX={1}>
          <Box flexDirection="row" gap={1}>
            {q.header && (
              <Text bold color="accent">
                {q.header}
              </Text>
            )}
            <Text dimColor>
              Question {page + 1} of {questions.length}
              {q.multiSelect ? " · select any" : ""}
            </Text>
          </Box>
          <Text bold>{q.question}</Text>
          <Box flexDirection="column">
            {q.options.map((o, i) => (
              <Box flexDirection="column">
                <Button
                  key={`opt-${page}-${i}`}
                  plain
                  onPress={() => pick(o.label)}
                >
                  {`${mark(o.label)} ${o.label}`}
                </Button>
                {o.description && (
                  <Text dimColor>{`      ${o.description}`}</Text>
                )}
              </Box>
            ))}
          </Box>
          <Input
            key={`other-${page}`}
            label="Other: "
            placeholder="type your own answer"
            value={a.other}
            submitLabel={isLast ? "submit" : "next"}
            onInput={(value) =>
              void setAnswer((x) => ({
                selected: q.multiSelect ? x.selected : [],
                other: value,
              }))
            }
            onSubmit={async (value) => {
              await setAnswer((x) => ({
                selected: q.multiSelect ? x.selected : [],
                other: value,
              }));
              if (isLast) await submit();
              else await goTo(page + 1);
            }}
          />
          <Box flexDirection="row" gap={2}>
            {page > 0 && (
              <Button key="back" onPress={() => goTo(page - 1)}>
                Back
              </Button>
            )}
            {!isLast && (
              <Button key="next" onPress={() => goTo(page + 1)}>
                Next
              </Button>
            )}
            <Button
              key="submit"
              variant={isLast ? "primary" : "secondary"}
              onPress={submit}
            >
              Submit
            </Button>
            <Button
              key="cancel"
              dimColor
              onPress={() => update($, pending, () => null)}
            >
              Cancel
            </Button>
          </Box>
        </Box>
      </Box>
    );
  });
};
