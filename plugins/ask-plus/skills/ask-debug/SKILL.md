---
name: ask-debug
description: Open the ask-plus form with a fixed set of test questions, to check it renders, takes answers on every page and returns them. Use when debugging or changing the ask-plus plugin, or when asked to "try the ask dialog".
---

# Try the ask-plus form

Use this to check the ask-plus form end to end. It is for debugging the plugin, not for asking the user real questions.

## Steps

1. Load the tool: `ToolSearch` with query `select:mcp__ask-plus__ask`. It is deferred, so it cannot be called before this.
2. Call `mcp__ask-plus__ask` once with the questions below, unchanged.
3. The call returns at once with a note that the form is shown. **End your turn** and say what to do (see "Tell the user"). Do not guess the answers.
4. The user's answers arrive in their next turn as a note from the plugin (the chat itself shows only a short line). Compare them with what the user says they picked, using the checklist below.

## The questions

```json
{
  "questions": [
    {
      "header": "Many options",
      "question": "Pick the last option (month 12)?",
      "options": [
        { "label": "January" }, { "label": "February" }, { "label": "March" },
        { "label": "April" }, { "label": "May" }, { "label": "June" },
        { "label": "July" }, { "label": "August" }, { "label": "September" },
        { "label": "October" }, { "label": "November" }, { "label": "December" }
      ]
    },
    {
      "header": "Multi",
      "question": "Select two of these?",
      "multiSelect": true,
      "options": [
        { "label": "Tea", "description": "Hot" },
        { "label": "Coffee", "description": "Hotter" },
        { "label": "Water", "description": "Not hot" }
      ]
    },
    {
      "header": "Other box",
      "question": "Skip the options and type a word in the Other box?",
      "options": [{ "label": "Skip" }, { "label": "Later" }]
    },
    {
      "header": "Back/Next",
      "question": "Press Back, then Next, then pick Yes. Did the page change each time?",
      "options": [{ "label": "Yes" }, { "label": "No" }]
    },
    {
      "header": "Unanswered",
      "question": "Leave this one unanswered and press Submit.",
      "options": [{ "label": "A" }, { "label": "B" }]
    }
  ]
}
```

## Tell the user

Ask them to work through all five pages and press Submit on the last one: pick December, tick Coffee and Water, type a word in the Other box on page 3, use Back and Next on page 4, then Submit page 5 without choosing.

## Checklist for the returned answers

| Page | Expected |
| --- | --- |
| 1 | `December` (a single pick moves on to the next page by itself) |
| 2 | `Coffee; Water` |
| 3 | `Other: <the word they typed>` |
| 4 | `Yes` |
| 5 | `(no answer)` |

Report which rows match. Any row that does not match is a bug in the form: say which page and what came back instead. A question the user says they answered that comes back as `(no answer)` means a click or typed text was lost.

Also ask the user to confirm these, which only they can see:

- The form drew under the tool call, with the page counter and the chip.
- After Submit the form disappeared and the chat showed only the dim "The user submitted their answers." line.

## Notes

- The tool returns at once, so there is no timeout to wait out. If the call errors, report the error text as it is.
- Only one form is open at a time; calling the tool again replaces an unanswered one.
- Press Cancel to close the form without sending anything. That path sends no answers, so nothing arrives in the next turn.
