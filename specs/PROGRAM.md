# Program DSL and Plan model

The app takes a **program** written in a small text DSL, plus a **max** for each lift that uses percentages, and produces a **plan**: every week, day, and set with the weight to lift.

```
text ──parse──▶ Program (day → week, as authored)
                   │
                   └──plan(program, maxes)──▶ Plan (week → day, with weights)
```

The Program shape mirrors how the file is written. The Plan shape mirrors how the lifter trains. `plan` does the transpose.

## Program files

Programs live in `src/programs/`, one file each, with the extension `.program`. The file is DSL text and nothing else.

- **Id** is the filename without the extension: `bench_3x_basic.program` has the id `bench_3x_basic`.
- **Name** is what the user sees. It comes from the `Name:` line in the front matter, and falls back to the id when there is none.
- **Adding a program** means dropping a file in the folder. There is no list to update.
- **Loading** is in `src/programs/index.ts`, which bundles every `*.program` file as raw text with Vite's glob import:

  ```js
  export const programs = Object.fromEntries(
    Object.entries(
      import.meta.glob('./*.program', { query: '?raw', import: 'default', eager: true }),
    ).map(([path, text]) => [path.slice(2, -'.program'.length), text]),
  )
  ```

  `programs` is `{ [id]: text }`.
- **Using one** from `main.ts`: `parse(programs.bench_3x_basic)`. Parsing happens at runtime, so a syntax error surfaces with its line number in the page.
- The parser, `src/parse.ts`, knows nothing about files. It takes text and returns a Program. Tests read `.program` files straight from disk.

`bench_3x_basic.program` is the example below, and the parser's main fixture.

## DSL

### Example (`src/programs/bench_3x_basic.program`)

```
# 4 week block

Name: Bench 3x Basic
Main Lift*: Bench Press, OHP, Incline DB Press, *custom
Accessory 1: Barbell Curl, *custom
---

Day 1: Week 1/2/3/4
Main Lift: 5x5 75% / 4x3 80%, 3x6 75% / 4x3 85%, 3x8 75% / 3x2 80%, 3x5 75%
Accessory 1: 4x12

Day 2: Week 1-4 # Shortcut for 1/2/3/4
Main Lift: 1x8 50%, 1x6 60%, 2x4 70%, 2x3 80% /
           1x8 50%, 2x6 60%, 2x5 75%, 2x4 75%, 3x3 80% /
           1x8 50%, 2x6 60%, 2x5 70%, 2x3 80%, 2x1 90% /
           1x5 50%, 1x4 60%, 1x3 70%, 2x3 75%, 2x2 80%

Day 3: Week 1-3
Main Lift: 1x9* 80%

Day 3: Week 4
Main Lift: 1x5* 85%
```

### Grammar

```
file     := [frontmatter "---"] section*
frontmatter := (name | lift)*
name     := "Name" ":" text
lift     := label ["*"] ":" option ("," option)*
option   := text | "*custom"
header   := "Day" n ":" "Week" weeklist
weeklist := item ("/" item)*          # "1/2/3/4", "1-4", "1-2/4"
item     := n | n "-" m
line     := label ":" entry ("/" entry)*
entry    := block ("," block)*        # one entry = one week
block    := [sets "x"] reps ["*"] [percent]
percent  := n "%"                     # decimals allowed: 77.5%
```

`n`, `m`, `sets`, `reps` are positive integers, except `percent`, which may be decimal.

### Rules

**Front matter**
- Front matter is optional. It is everything before the first line that is exactly `---`. A file with no `---` line has no front matter, and its first line starts the body.
- `Name: Bench 3x Basic` gives the program its **name**. `Name` is case-insensitive and reserved: it is never a lift label, and `Name*:` is an error. The name is the rest of the line, trimmed, and must not be empty. At most one `Name:` line, anywhere in the front matter.
- Every other line declares a **lift** the program lets the user choose: `Main Lift*: Bench Press, OHP, *custom`.
- The label is a placeholder. It matches the lines of the body with the same label, and the chosen lift's name is shown in its place.
- Options are comma separated. The first one is the default.
- A `*` after the label makes the lift **primary**: its choice is shown to the user by default. Other lifts are shown only when the user asks for all the options (see UI).
- `*custom` is the one special word. It adds a choice that lets the user type their own name. A lift needs at least one option besides `*custom`. Any other `*word` is an error.
- A label may be declared only once, and must match at least one line in the body. A lift that matches none is an error, since that is almost always a misspelling.
- Body lines whose label is not declared are fine. They just show their label as written.

**Lexing**
- `#` starts a comment that runs to the end of the line. Comments are stripped before anything else, including the continuation check.
- Blank lines are ignored.
- A line ending in `/` (after comment stripping) continues onto the next line.

**Sections**
- A `Day … Week …` header opens a section. The section lasts until the next header.
- A section's lines apply to the weeks named in its header.
- `Day` and `Week` are case-insensitive: `day 1: week 1-4` is valid. A line is a header when it starts with the whole word `Day`, so a label like `Daylight Press` is still a label.
- Day and week are numbers. `Day 1` is day `1`. Non-numeric day names are a parse error.
- Sections merge by day number. A second `Day 3:` header adds weeks to the existing Day 3.
- Order in the file does not matter. Days and weeks are sorted numerically in the output.
- A day may have gaps in its weeks. A missing week is not an error.

**Lines**
- A label is free text before the first `:`. No label has special meaning (`Main Lift` is just a name).
- A line has exactly 1 entry or exactly N entries, where N is the number of weeks in the header.
  - 1 entry applies to every week in the header.
  - N entries apply to the weeks in header order.
  - Any other count is an error.
- The same label defined twice for the same day and week is an error.

**Blocks**
- `sets` defaults to 1: `5 50%` is `1x5 50%`, and `12` is `1x12`.
- `*` marks AMRAP: reps is the target, as a guide only.
- `*` requires `sets == 1`. `3x5*` is an error. Write `2x5 50%, 1x5* 50%` instead.
- `percent` is optional. A block without one has no weight.
- Reps are a single integer. Ranges (`10-12`) are an error.

### Errors

Every error names the line number and the rule it broke. Validation runs after the whole file is read, so merged sections are checked together.

Examples:
- `line 9: Day 2 "Main Lift" has 3 entries, expected 1 or 4`
- `line 14: "3x5*" is ambiguous, use "2x5, 1x5*"`
- `line 20: Day 3 week 4 "Main Lift" already defined at line 17`

## Program model (parser output)

```js
/** @typedef {{ sets: number, reps: number, percent?: number, amrap?: true }} Block */
/** @typedef {{ label: string, blocks: Block[] }} Line */
/** @typedef {{ week: number, lines: Line[] }} Week */
/** @typedef {{ day: number, weeks: Week[] }} Day */
/** @typedef {{ label: string, options: string[], custom?: true, primary?: true }} Lift */
/** @typedef {{ name?: string, lifts: Lift[], days: Day[] }} Program */
```

- `name`, `percent`, `amrap`, `custom` and `primary` are omitted when absent, never `null` or `false`.
- `lifts` is in file order, and is `[]` when there is no front matter.
- `plan` ignores `lifts`. Lift names are applied by the UI, which looks each placeholder label up in the user's choices.
- Broadcast entries are expanded. Downstream code never sees the 1-entry shorthand.
- Days and weeks are sorted numerically.

## Plan model (planner output)

```js
/** @typedef {Block & { weight?: number }} PlannedBlock */
/** @typedef {{ label: string, blocks: PlannedBlock[] }} PlannedLine */
/** @typedef {{ day: number, lines: PlannedLine[] }} PlannedDay */
/** @typedef {{ week: number, days: PlannedDay[] }} PlannedWeek */
/** @typedef {{ weeks: PlannedWeek[] }} Plan */
```

- `maxes` maps a line's label (the placeholder, e.g. `Main Lift`) to that lift's max, as a number: `plan(program, { 'Main Lift': 200 })`.
- `weight = maxes[label] * percent / 100`. Multiply before dividing to limit float noise.
- `plan(program, maxes, rounding)` takes an optional third argument, a rounding strategy. With none, weights are the raw result. See Rounding.
- With `smart`, one block can become two planned blocks with the same `reps`, `percent` and other fields but different `sets` and `weight`, lightest first. The plan then has more blocks than the program.
- Blocks without `percent` get no `weight`, and neither do percent blocks whose lift has no entry in `maxes`.
- Weeks are sorted numerically. Days within a week are sorted numerically.
- A day with no entry for a week is left out of that week. A week no day defines is not emitted.

## Rounding

Weights are rounded to a multiple of 2.5kg (`STEP` in `src/rounding.ts`). There are four strategies:

- `closest`: the nearest multiple. A weight exactly halfway rounds up (146.25 becomes 147.5).
- `floor`: the multiple at or below.
- `ceiling`: the multiple at or above.
- `smart`: works on a whole block of sets, not one weight. If the weight is not on a multiple, some sets go at the floor and the rest at the ceiling, chosen so the total work (`sets × weight`) is as close as possible to what exact weights would give. A tie goes to **more floor sets than ceiling sets**. The floor sets come first in the plan, so weights go up. A single set is never split, so for one set `smart` is `closest` with halfway rounding down.

  Example: 5x5 at 72kg is 360kg of work. 70kg and 72.5kg can match it exactly with 1 set at 70kg and 4 sets at 72.5kg. Halfway, 3x5 at 146.25kg would be 2 floor sets and 1 ceiling set (not 1 and 2).

A weight already on a multiple is unchanged by every strategy, and `smart` does not split it. The division by the step is trimmed of float noise first, so an exact multiple never lands on the wrong side. The step is fixed for now, and `src/rounding.ts` is the only place that knows it. `roundBlock(weight, sets, strategy)` returns the weights and how many sets use each: one part for the first three strategies, up to two for `smart`.

## UI

Top to bottom: a **Show configuration** switch; the configuration, which is a row with the **Program** and **Rounding** dropdowns, the primary lift rows and the undeclared lift rows, an optional **Show all the options** switch, then the other lift rows; the plan; and a **Dark mode** switch at the very bottom. The plan re-renders on every change. There is no page title.

- The **Show configuration** switch shows and hides the configuration, which sits together in one box. They are shown on a first visit, and stay as the user left them after that. The plan is always shown.
- **Dark mode** is low contrast, so it stays out of the way. It starts at the system setting. Ticking or unticking it overrides the system. A choice that matches the system is forgotten, so the page follows the system again.

- The Program dropdown has one option per id in `programs`, showing the program's name, sorted by name. A program with a syntax error shows its id until it is fixed.
- The **Rounding** dropdown offers Smart (the default, listed first), Closest, Floor and Ceiling, and applies to every weight in the plan. It is labelled with the step, `Rounding (2.5kg)`.
- **Lift dropdowns** come from the program's front matter. Each lists the lift's options, plus `Custom…` when the lift has `*custom`. Choosing `Custom…` shows a text box. A blank custom name falls back to the placeholder label.
- **Maxes are per lift.** Only lifts that have percentages need one, so a lift row has a **Max (kg)** input only if some block of that lift has a percent. Lifts without percentages (like `Accessory 1`) have none.
- A max belongs to the chosen lift's *name*, not the placeholder: it is stored under `Bench Press`, so switching `Main Lift` to `OHP` shows OHP's max, and switching back restores the bench max. Maxes are shared across programs. A blank custom name uses the placeholder label as the name.
- A label with percentages but no front matter entry (e.g. `stupid.program`) still gets a row, with just its label and a max input.
- By default only primary lifts get a dropdown. Turning on **Show all the options** shows a row for every other lift too, below the switch. The switch appears only when the program has non-primary lifts. Lifts whose row is hidden keep their choice, and the plan always uses every lift's choice. A hidden lift's max can't be edited, so a percent lift that has never been given a max shows no weights until Show all the options is turned on.
- Choices live in `src/lifts.ts`. A saved choice that is no longer valid for the program falls back to the lift's first option.
- Everything is remembered in `localStorage` under the key `wo-planner`, and restored on load (`src/settings.ts`): program (by id), rounding, show all the options, whether the configuration is shown, theme, each program's lift choices, and the maxes by lift name. A saved program that no longer exists falls back to the first one in the dropdown. If storage is unavailable or holds junk, the app starts empty.
- The plan shows as soon as a program is selected. A lift with no max shows its sets and reps without weights.
- Weights are shown exactly as `plan` returns them. The UI does no rounding or other logic of its own.
- The whole plan is one table. Lift runs down the left, and each week is a column headed `Week 1`, `Week 2`, …. Days and weeks are in numeric order.
- Each day opens with a full-width heading row, `Day 1`, followed by its lifts. A row is one lift on one day, and the Lift cell shows the chosen name, once, not in every cell.
- On a narrow screen the weeks scroll sideways while the Lift column stays in place.
- A day's lifts are listed in order of first appearance across its weeks.
- A cell holds that lift's blocks for that week, one per line: `4x3 160kg` then `3x6 150kg`. They are plain lines, not a nested table.
- Weights are always kg. Percentages are not shown.
- A block reads `<sets>x<reps>`, with a `*` for AMRAP, followed by ` <weight>kg` when it has a weight: `5x5 150kg`, `1x9* 160kg`, `4x12`. A single set is not shortened.
- A lift with nothing in a week leaves that cell empty.
- A syntax error in the chosen program is shown in place of the plan, with its line number.

### Plan for the example (week 1 and week 4, `{ 'Main Lift': 200 }`)

```js
{
  weeks: [
    { week: 1, days: [
      { day: 1, lines: [
        { label: "Main Lift", blocks: [
          { sets: 5, reps: 5, percent: 75, weight: 150 } ] },
        { label: "Accessory 1", blocks: [
          { sets: 4, reps: 12 } ] },
      ]},
      { day: 2, lines: [
        { label: "Main Lift", blocks: [
          { sets: 1, reps: 8, percent: 50, weight: 100 },
          { sets: 1, reps: 6, percent: 60, weight: 120 },
          { sets: 2, reps: 4, percent: 70, weight: 140 },
          { sets: 2, reps: 3, percent: 80, weight: 160 } ] },
      ]},
      { day: 3, lines: [
        { label: "Main Lift", blocks: [
          { sets: 1, reps: 9, percent: 80, weight: 160, amrap: true } ] },
      ]},
    ]},
    // weeks 2 and 3 follow the same shape
    { week: 4, days: [
      { day: 1, lines: [ /* … */ ] },
      { day: 2, lines: [ /* … */ ] },
      { day: 3, lines: [
        { label: "Main Lift", blocks: [
          { sets: 1, reps: 5, percent: 85, weight: 170, amrap: true } ] },
      ]},
    ]},
  ],
}
```
