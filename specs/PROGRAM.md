# Program DSL and Plan model

The app takes one or more **programs** written in a small text DSL, a **layout** that puts each program day on a day of the training week, and a **max** for each lift that uses percentages. From these it produces a **plan**: every week, day, and set with the weight to lift.

```
text ──parse──▶ Program (day → week, as authored)
                   │
                   └──plan(selected programs + layouts, maxes)──▶ Plan (week → real day, with weights)
```

The Program shape mirrors how the file is written. The Plan shape mirrors how the lifter trains. `plan` does the transpose, and merges the selected programs into one week.

## Program files

Programs live in `src/programs/`, one file each, with the extension `.program`. The file is DSL text and nothing else.

- **File names** are a three-digit number, `_`, and a slug: `001_bench_3x_basic.program`.
- **Id** is the number, as text: `001`. It is the program's identity everywhere, in saved settings and links, so the slug is only for people reading the folder: renaming it breaks nothing. A number is never reused, even after its program is deleted. Programs are never listed by number.
- **Name** is what the user sees. It comes from the `Name:` line in the front matter, and falls back to the slug when there is none.
- **Adding a program** means dropping a file in the folder. There is no list to update.
- **Loading** is in `src/programs/index.ts`, which bundles every `*.program` file as raw text with Vite's glob import, and hands the files to `programFiles(files)` in `src/programFiles.ts`. That returns `{ [id]: { slug, text } }`, and throws if a file name does not start with three digits and `_`, or two files share a number: the app does not start until the folder is fixed.
- **Using one** from `main.ts`: `parse(programs['001'].text)`. Parsing happens at runtime, so a syntax error surfaces with its line number in the page.
- The parser, `src/parse.ts`, knows nothing about files. It takes text and returns a Program. Tests read `.program` files straight from disk.

`001_bench_3x_basic.program` is the example below, and the parser's main fixture.

## DSL

### Example (`src/programs/001_bench_3x_basic.program`)

```
# 4 week block

Name: Bench 3x Basic
Main Lift*: Bench Press, OHP, Incline DB Press
Accessory 1: Barbell Curl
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
Main Lift: 1x9+ 80% success:increase-max

Day 3: Week 4
Main Lift: 1x5+ 85% success:increase-max
```

### Grammar

```
file     := [frontmatter "---"] section*
frontmatter := (name | hint | list | lift)*
name     := "Name" ":" text
hint     := "(" note ")" ":" text       # explains a note, e.g. (EMOM): Every minute on the minute
list     := name "[]" ":" option ("," option)*
lift     := label ["*"] ":" option ("," option)*
option   := text | name "[]"          # a reference to a list
header   := "Day" n ":" "Week" weeklist
          | "Week" weeklist             # shorthand for "Day 1: Week …", one-day programs only
weeklist := item ("/" item)*          # "1/2/3/4", "1-4", "1-2/4"
item     := n | n "-" m
line     := label ":" entry ("/" entry)*
entry    := block ("," block)*        # one entry = one week
block    := [sets "x"] count [percent] [action]
count    := reps ["-" reps] [note] ["+"] [note]   # one note, either side of the "+"
         | bracket [note]
bracket  := "[" n "+" "=>" var "]"                # an AMRAP: the reps recorded go into var
         | "[" var [("+" | "-") n] "]"           # reps worked out from var
var      := word ("_" word)*                      # snake_case: lowercase letters and "_", no digits
note     := "(" text ")"               # shown to the user, e.g. 6x3(EMOM) 60%
percent  := n "%"                     # decimals allowed: 77.5%
action   := "success" ":" name        # name is one of the actions below, e.g. success:increase-max
```

`n`, `m`, `sets`, `reps` are positive integers, except `percent`, which may be decimal.

### Rules

**Front matter**
- Front matter is optional. It is everything before the first line that is exactly `---`. A file with no `---` line has no front matter, and its first line starts the body.
- `Name: Bench 3x Basic` gives the program its **name**. `Name` is case-insensitive and reserved: it is never a lift label, and `Name*:` is an error. The name is the rest of the line, trimmed, and must not be empty. At most one `Name:` line, anywhere in the front matter.
- A line whose label ends in `[]` declares a **list**: a named set of options that is never shown to the user. `Lifts[]: Bench Press, OHP, Incline DB Press`. A list is used by writing its name and `[]` as an option of a lift or of another list: `Main Lift*: Lifts[]`.
  - A reference is replaced, in place, by the list's options, as if they had been written there. It can sit among other options: `Main Lift*: Lifts[], Squat`.
  - Lists are matched by name, case-insensitively. A list may be declared after the line that uses it: references are resolved once all of the front matter is read.
  - A list needs at least one option. `[]` with no name and `Lifts*[]` are errors. A list may be declared only once. A reference to an undeclared list is an error, and so is a list that refers to itself, directly or through other lists.
  - A list does not need to match a line in the body. Keeping list names apart from lift labels is up to the writer.
- A line whose label is a note in brackets declares a **hint**: `(EMOM): Every minute on the minute.` It explains that note to the user (see UI). The label is the note exactly as written in the body, and the text is the rest of the line, trimmed, commas and all: it is not split into options. A hint's note and text must not be empty. A note can have at most one hint, and a hint must match a note used in the body, since otherwise it is almost always a misspelling. A note with no hint is shown as usual.
- Every other line declares a **lift** the program lets the user choose: `Main Lift*: Bench Press, OHP`.
- The label is a placeholder. It matches the lines of the body with the same label, and the chosen lift's name is shown in its place.
- Options are comma separated. The first one is the default.
- A `*` after the label makes the lift **primary**: its choice is shown to the user by default. Other lifts are shown only when the user asks for all the options (see UI).
- Every lift also lets the user type their own name (`Custom…`, see UI), so there is nothing to write for it. A lift needs at least one option, after lists are expanded. The old `*custom` word is an error, as is any other `*word`.
- A label may be declared only once, and must match at least one line in the body. A lift that matches none is an error, since that is almost always a misspelling.
- Body lines whose label is not declared are fine. They just show their label as written.

**Lexing**
- `#` starts a comment that runs to the end of the line. Comments are stripped before anything else, including the continuation check.
- Blank lines are ignored.
- A line ending in `/` (after comment stripping) continues onto the next line.

**Sections**
- A `Day … Week …` header opens a section. The section lasts until the next header.
- A section's lines apply to the weeks named in its header.
- A program with only one day can write `Week 1-4` instead of `Day 1: Week 1-4`. The two mean the same, can be mixed, and sections merge as usual. `Week` headers have no colon. If the program has any day other than 1, a `Week` header is an error that names its line, since it would be ambiguous.
- `Day` and `Week` are case-insensitive: `day 1: week 1-4` is valid. A line is a header when it starts with the whole word `Day`, so a label like `Daylight Press` is still a label.
- Day and week are numbers. `Day 1` is day `1`. Non-numeric day names are a parse error.
- Sections merge by day number. A second `Day 3:` header adds weeks to the existing Day 3.
- A program has at most 7 days, so it fits in a week. An eighth day is an error on its first header.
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
- A **note** is text in brackets straight after the reps, or after the `+` of an AMRAP (`1x5+(OR-MAX) 85%`): `6x3(EMOM) 60%`, `1x1(MAX) 105%`. It is shown to the user next to the block and has no other effect. It can be any text except `(`, `)`, `,`, `/` and `#`, which the DSL already uses, and cannot be empty.
- `sets` defaults to 1: `5 50%` is `1x5 50%`, and `12` is `1x12`.
- `+` marks AMRAP: reps is the target. Writing `*` for AMRAP is an error that says to use `+`.
- `+` requires `sets == 1`. `3x5+` is an error. Write `2x5 50%, 1x5+ 50%` instead.
- An **action** runs when something happens to the block. The only trigger is `success`: an AMRAP succeeded when the reps the user recorded are at least the target (`1x5+` with 5 reps is a success). `1x9+ 80% success:increase-max` runs `increase-max` on success.
- An action needs `+` (or the AMRAP bracket `[11+=>r]`). An unknown trigger or action is an error that lists the valid ones.
- An AMRAP without an action is still recorded, and nothing happens on success.
- Actions are listed in `src/actions.ts`, the only place that knows them. Adding one means adding an entry there. They act through a small set of effects, so far one:
  - `increase-max`: raises the lift's max by the minimum increase (`STEP`, 2.5kg) for every later block of that lift. Later means a later week, or the same week and a later day. Increases stack. The AMRAP itself and everything before it are unchanged.
- `percent` is optional. A block without one has no weight.
- Reps are an integer, or a **range** `10-12`: `4x10-12` is 4 sets of 10 to 12 reps. A range is only for blocks without a percent, and the top must be above the bottom. A range with a percent or with `+` is an error.
- Reps can also be a bracket, which involves a variable (see Variables).

**Variables**

A variable carries reps recorded on an AMRAP to a later block of the same line: `Squat: 1x[11+=>r] 75% success:increase-max, 3x[r-2] 75%` is a top set of 11 or more, then 3 sets of two fewer reps than were done. A variable is only for reps, never for sets or percent. Whenever a variable is involved, the reps are written in brackets, and a bracket has exactly two forms:

- **Assign**, `[11+=>r]`: an AMRAP with target 11, whose recorded reps go into `r`. The left side is only `n+`, with no operations. Everything said about `+` applies: `sets` must be 1 (`3x[11+=>r]` is an error), and `success:` compares the recorded reps with the target 11.
- **Read**, `[r]`, `[r+2]` or `[r-2]`: the reps of a block that is not an AMRAP, worked out from `r`. The result is never less than 1.
- Inside brackets, a `+` straight before `=>` marks the AMRAP. Anywhere else it is an operator.
- A bracket with a variable in it is the only use of brackets for reps. `[11+]`, `[5]`, `[11-2]`, a read with more than one operation or more than one variable, and a range with a bracket in it are errors.
- A **note** goes after the `]`: `1x[11+=>r](OR-MAX) 75%`. A bracket cannot hold one.
- A variable name is snake_case: lowercase letters and `_`, no digits, and it must start and end with a letter. Uppercase is an error, not changed to lowercase.
- **Scope.** A variable exists only in the line it is assigned on, in that day and week. It is not seen by other lines, days or weeks. A variable must be assigned before the block that reads it, reading left to right. Assigning the same name twice in a line, or reading a name not assigned before, is an error.
- Until the AMRAP's reps are recorded, a read block uses the AMRAP's target as the value of the variable, so `3x[r-2]` after `1x[11+=>r]` is 3x9. The plan marks such a block as an **estimate** (see Plan model). Once the reps are recorded it is no longer an estimate.

### Errors

Every error names the line number and the rule it broke. Validation runs after the whole file is read, so merged sections are checked together.

Examples:
- `line 9: Day 2 "Main Lift" has 3 entries, expected 1 or 4`
- `line 14: "3x5+" is ambiguous, use "2x5, 1x5+"`
- `line 20: Day 3 week 4 "Main Lift" already defined at line 17`

## Program model (parser output)

```js
/** @typedef {{ variable: string, offset: number }} RepsFrom */  // reps worked out from a variable: [r-2] is { variable: 'r', offset: -2 }
/** @typedef {{ sets: number, reps: number | RepsFrom, maxReps?: number, note?: string, percent?: number, amrap?: true, assign?: string, onSuccess?: string }} Block */
/** @typedef {{ label: string, blocks: Block[] }} Line */
/** @typedef {{ week: number, lines: Line[] }} Week */
/** @typedef {{ day: number, weeks: Week[] }} Day */
/** @typedef {{ label: string, options: string[], primary?: true }} Lift */
/** @typedef {{ name?: string, hints?: Record<string, string>, lifts: Lift[], days: Day[] }} Program */
```

- `reps` is a number, or a `RepsFrom` for a read bracket. `assign` is the variable an AMRAP bracket assigns, and its `reps` is the target.
- `name`, `hints`, `maxReps`, `note`, `percent`, `amrap`, `assign`, `onSuccess` and `primary` are omitted when absent, never `null` or `false`.
- `lifts` is in file order, and is `[]` when there is no front matter.
- `plan` ignores `lifts`. Lift names are applied by the UI, which looks each placeholder label up in the user's choices.
- Broadcast entries are expanded. Downstream code never sees the 1-entry shorthand.
- Days and weeks are sorted numerically.
- A program's **length** is its highest week number. A program whose weeks are 1, 2 and 4 is 4 weeks long.

## Combining programs

The user can select several programs at once, for example Bench 3x Basic (3 days) and Deadlift 1x (1 day). Together they train 4 program days a week.

- **Selected programs must have the same length, except that 1-week programs go with any.** A 1-week program is the same every week of the plan: its week 1 is used for every week. Two programs of different lengths, neither of them 1 week, cannot be combined: the UI prevents it, and `plan` throws if asked. The plan is as long as the longest selected program. Each repeated week is its own week for AMRAP results (keys use the plan's week), and actions carry forward week to week as usual.
- **Order.** The selected programs are ordered as in the program list (see UI): by length, then by name. That order decides the starting layout and the order of lines within a real day.
- **Lift identity.** A lift belongs to its program. Where one string is needed, it is written `id:label`, e.g. `deadlift_1x_basic:Accessory`. Two programs can each have an `Accessory` line, and their choices, maxes passed to `plan`, results and actions never mix. Maxes the user types are still stored by lift *name* (see UI), so two programs that both train Bench Press share its max.
- **Program days and real days.** A *program day* is a `Day n` from a program file. A *real day* is a day of the training week, numbered 1 to 7. They are not tied to the calendar: Day 1 is whatever day the lifter starts the week on.

### Layout

A **layout** puts each day of one program on a real day: `{ [programDay]: realDay }`, e.g. `{ 1: 1, 2: 3, 3: 5 }` for real days 1, 3 and 5.

- Every program day is on exactly one real day. There are no unplaced days.
- Any number of program days can share a real day, from the same program or different ones.
- Days can be in any order: Day 3 can come before Day 1 in the week.
- The **compact** layout is the starting point: a program's nth day (by position, not by its number) goes on real day n. Bench 3x Basic and Deadlift 1x start as real day 1: Bench Day 1 and Deadlift Day 1; real day 2: Bench Day 2; real day 3: Bench Day 3.
- Each program's layout is stored by its id and kept when the program is unselected, so selecting it again restores it. A program with no saved layout, or whose saved layout no longer fits it (a day missing, an extra day, a real day outside 1–7), uses the compact layout.
- `src/layout.ts` owns this: `compactLayout(program)`, `resolveLayout(program, saved)` (the saved layout if it fits, otherwise compact), `programLength(program)`, and `lengthsCombine(lengths)` (whether programs of these lengths can be combined).

## Plan model (planner output)

```js
/** @typedef {{ id: string, program: Program, layout: Layout }} SelectedProgram */
/** @typedef {Record<number, number>} Layout */  // program day -> real day
/** @typedef {Omit<Block, 'reps' | 'assign'> & { reps: number, estimate?: true, weight?: number, key?: string }} PlannedBlock */
/** @typedef {{ program: string, programDay: number, label: string, blocks: PlannedBlock[] }} PlannedLine */
/** @typedef {{ day: number, lines: PlannedLine[] }} PlannedDay */  // day is the real day, 1–7
/** @typedef {{ week: number, days: PlannedDay[] }} PlannedWeek */
/** @typedef {{ weeks: PlannedWeek[] }} Plan */
```

- `plan(selected, maxes, rounding, results)`. `selected` is the selected programs in order, each with its id, parsed program, and a complete layout (see Layout).
- A planned line carries the program's `id`, the `programDay` it came from, and its `label`. Together they identify a line within a real day, since one real day can hold two days of the same program.
- `maxes` maps `id:label` to that lift's max, as a number: `plan(selected, { '001:Main Lift': 200 })`.
- `weight = max * percent / 100`. Multiply before dividing to limit float noise.
- `rounding` is optional, a rounding strategy. With none, weights are the raw result. See Rounding.
- `results` is optional: the reps the user recorded for AMRAPs, and the weights for blocks with no percent, by program id, then by key: `{ [id]: { [key]: reps } }`. A block with no percent also has the reps of each of its sets recorded, under `key#set` with the set counted from 0 (`setKey` in `src/sets.ts`): `1.1.Accessory 1.0#2` is the third set. The **key** of an AMRAP is `week.day.label.index`, using the program's own day number, where `index` is the block's position in its line as written (`resultKey` in `src/plan.ts`). Every planned AMRAP block carries its `key`, and so does every block with no percent and no AMRAP (the key its recorded weight is stored under; custom exercises get one too, from the real day and the exercise's name). Keys do not depend on the layout, so moving a day keeps its recorded results.
- `plan` walks the blocks in **training order**: week, then real day, then program order, then program day, then line order. An AMRAP whose recorded reps are at least its target and that has an action runs the action, which changes what follows in training order. The weight uses the lift's max as changed by earlier actions, before rounding. With no `results`, nothing changes. Moving days in the layout can change which blocks come after an action.
- An action changes only its own lift (`id:label`). An `increase-max` in one program does not raise a lift in another, even one with the same name.
- Variables are resolved in the same walk (see Variables). A planned block's `reps` is always a number. It has `estimate: true` when it was worked out from a variable whose AMRAP has no recorded reps yet, so the target stood in for them. A recorded result of 0 reps counts as recorded. Planned blocks do not carry `assign`.
- With `smart`, one block can become two planned blocks with the same `reps`, `percent` and other fields but different `sets` and `weight`, lightest first. The plan then has more blocks than the program.
- Blocks without `percent` get no `weight`, and neither do percent blocks whose lift has no entry in `maxes`.
- Weeks are sorted numerically. Real days within a week are sorted numerically. Lines within a real day are in training order.
- A program day with no entry for a week adds nothing to that week. A real day with nothing on it is left out of that week (a rest day). A week nothing defines is not emitted.
- `plan` throws if the selected programs cannot be combined (see Combining programs), or if a layout misses a day or uses a real day outside 1–7.
- With no programs selected, the plan has no weeks.
- Custom exercises are added to the plan after `plan`, by `withCustom` (see Custom exercises).

## Custom exercises

The user can add a few exercises of their own to a training day, on top of what the programs put there: a face pull here, a plank there. They are kept plain on purpose: sets and reps, the same every week, with no weight. Anything that changes from week to week belongs in a program.

- A custom exercise belongs to a **real day**, not to a program day: moving a program day on the board leaves the custom exercises where they are.
- A real day is **custom** or not. Only a custom day's exercises go in the plan. A day that stops being custom keeps its text, so making it custom again brings its exercises back.
- **Writing them.** Each real day has a text, one exercise per line: the name, a space, then the sets and reps: `Face pull 3x15`, `Curl 3x8-12`, `Plank 30`.
  - The sets and reps are `[sets "x"] reps ["-" reps]`, like a block of the DSL with no percent, note or `+`. `sets` defaults to 1, so `Plank 30` is `1x30`. `x` may be `X`, and spaces around `x` and `-` are allowed: `Curl 3 x 10`. A range's top must be above its bottom, and sets and reps are positive integers.
  - The name is the shortest start of the line that leaves sets and reps after a space, trimmed, and is shown as written: `Curl 3 x 10` is Curl doing 3x10, and `Squat 2 10` is Squat 2 doing 1x10.
  - Blank lines are skipped. A line that is not a name and sets and reps is an error, `write it like "Face pull 3x15" or "Curl 3x8-12"`, and so is a name already on that day, `"Curl" is already on this day`. Errors name their line, counted from 1 including blank lines.
  - A line with an error is left out until it is fixed. The other lines still count.
- `src/custom.ts` owns this: `parseCustom(text)` returns `{ exercises, errors }`, and `withCustom(plan, exercises)` adds the exercises of each real day (`{ [realDay]: CustomExercise[] }`) to a plan.

```js
/** @typedef {{ name: string, sets: number, reps: number, maxReps?: number }} CustomExercise */  // maxReps as in Block
/** @typedef {{ line: number, message: string }} CustomError */
```

**In the plan**
- In every week of the plan, each custom exercise becomes a line on its real day, after the programs' lines, in the order written: `{ program: "custom", programDay: 0, label: "Face pull", blocks: [{ sets: 3, reps: 15 }] }`. Program ids are numbers, so `custom` is never one.
- A real day with nothing from the programs that week gets its custom exercises alone, so custom exercises can make a training day. A plan with no weeks gets none.
- Lifts chosen as `None` are left out before custom exercises are added.

## Rounding

Weights are rounded to a multiple of 2.5kg (`STEP` in `src/rounding.ts`). There are four strategies:

- `closest`: the nearest multiple. A weight exactly halfway rounds up (146.25 becomes 147.5).
- `floor`: the multiple at or below.
- `ceiling`: the multiple at or above.
- `smart`: works on a whole block of sets, not one weight. If the weight is not on a multiple, some sets go at the floor and the rest at the ceiling, chosen so the total work (`sets × weight`) is as close as possible to what exact weights would give. A tie goes to **more floor sets than ceiling sets**. The floor sets come first in the plan, so weights go up. A single set is never split, so for one set `smart` is `closest` with halfway rounding down.

  Example: 5x5 at 72kg is 360kg of work. 70kg and 72.5kg can match it exactly with 1 set at 70kg and 4 sets at 72.5kg. Halfway, 3x5 at 146.25kg would be 2 floor sets and 1 ceiling set (not 1 and 2).

A weight already on a multiple is unchanged by every strategy, and `smart` does not split it. The division by the step is trimmed of float noise first, so an exact multiple never lands on the wrong side. The step is fixed for now, and `src/rounding.ts` is the only place that knows it. `roundBlock(weight, sets, strategy)` returns the weights and how many sets use each: one part for the first three strategies, up to two for `smart`.

## UI

Top to bottom: the plan; a row with a **Plan** switch and the **Dark mode** switch; and the configuration. The plan re-renders on every change. There is no page title.

The configuration is a box with the steps of setting up, as an accordion, and below them, at the bottom of the box, the **Rounding** dropdown. Below the box is the share button:

1. **Program Shape**: the **Programs** picker, then the **week layout**.
2. **Lift Selection**: what each lift is, grouped by program (see below).
3. **Custom Exercises**: the text of each custom day (see Custom exercises), shown only when the plan has a custom day.
4. **Initial Maxes**: a max per lift that has percentages, across every selected program (see below).

Rounding is shown whichever step is open (not in trainee-mode, see below).

- **Workout mode.** Not in planning-mode, each day heading of the plan table has **Track** buttons, with no colour of their own, in either trainer-mode or trainee-mode. Where every week shows, the heading has a Track button in each week's column (none where that week has no such day). On a phone, where one week shows, there is one, ending the heading flush with the table's edge. A button opens workout mode for that day in that week.
  - Workout mode fills the screen, hiding everything else, and shows the day in the week whose Track button was used. It has no week or day switching. A header gives `Day 2` and `Week 3`. All of the day's exercises show at once, in the order of the plan table, and scroll. **Finish** is at the bottom of the screen and returns to the plan table; so does Escape.
  - Each exercise has its name, then a row per set: `Set 1`, its reps and weight (`5 reps × 150kg`, or for a range `8-12 reps`), and a checkbox at the right. A block with no percent starts with a `Weight` row.
  - Reps are recorded as in the plan table (click the number, Enter or leaving the box records, Escape drops, an empty box forgets) for the last set of an AMRAP (`9+`, stored under the block's key) and for every set of a block with no percent (stored under `key#set`). A recorded value is bold and coloured as in the plan table. A block with no percent can also have its weight recorded.
  - Recording reps ticks that set's checkbox. Ticking an AMRAP's set with no reps recorded opens the reps box. Ticking a set of a block with no percent with no reps recorded records the planned reps (the minimum, for a range) as if typed; unticking it later leaves them. Unticking does not forget reps, and clearing reps does not untick. A set shows ticked when its reps are recorded, until the user unticks it.
  - Everything recorded is saved at once, as it is typed, and the plan behind updates (an AMRAP can change later weights). The ticks are kept only while the page is open: a reload forgets them. New Block forgets them too.
- **Export Block** and **New Block** are two buttons in a row below the share button, shown in both modes. Export Block at the left edge and New Block at the right.
  - Export Block copies the initial maxes and the plan with what was recorded as Markdown tables (`blockTable` in `src/export.ts`). The maxes come first, a row per lift in Initial Maxes, with columns Lift and Initial max (`112.5kg`, blank when not set). Then the plan table: a row per planned block, with columns Week, Day (as the plan numbers it), Exercise, Block (`1x9+ (MAX)`), Weight and Done. Weight is the planned weight, or for a block with no percent the weight recorded; Done is the reps recorded for an AMRAP, or for a block with no percent the reps of the sets recorded, shortened as in the plan table (`2x12 1x10`). A column is blank where nothing is recorded. `Table copied` shows between the buttons for two seconds; where copying is not possible, the table shows in a read-only box below, selected.
  - New Block asks first, in the bar above the plan: `Start a new block? This deletes the reps and weights you recorded. Your setup and maxes stay.` with **Start new block** and **Cancel**. Confirming deletes every recorded AMRAP result, weight and set's reps, and the ticks, goes back to the first week on a phone, and opens Initial Maxes so the user can set the maxes for the new block. Programs, layouts, lift choices, custom exercises, rounding and maxes are kept.
- **Trainer-mode and trainee-mode.** The app is in trainer-mode by default, with everything above. In **trainee-mode** the configuration shows only the **Initial Maxes** step, open from the start and not collapsible (its header has no chevron and does nothing when clicked; no step buttons on a phone): the other steps, the Rounding dropdown, the share controls, and the `Custom?` switches on the day headings are gone. The plan is as before. The mode is remembered. Opening a link made in trainee-mode puts the app in it. The way back is secret: toggling the Dark mode switch eight times (dark, light, four times over) within five seconds switches the mode, either way, and leaves the theme as it was.

- The **Plan** switch, on the left of the row, shows and hides the configuration: the box and the options below it together. They are shown on a first visit, and stay as the user left them after that. The plan is always shown.
- **On a phone the steps page like the weeks** instead of being an accordion: previous and next buttons around the step's name, and only that step's body below, with no headers or summaries. It starts at the first step; which step is shown is not remembered.
- **The accordion** (wide screens) has one step open at a time: opening one closes the others, and opening the open one closes it. Every step is closed on load; which step is open is not remembered. Each step's header shows its name, and closed it also shows a short summary: the selected programs' names; the chosen names of the primary lifts; the names of the custom exercises; and, if some max is missing, how many (`2 not set`), otherwise nothing.
- **Dark mode** is the switch on the right of the same row, so it is there whether the configuration is shown or not. It has no text: its thumb shows a sun, or a moon when dark mode is on, and slides with it. Its accessible name is `Dark mode`. It starts at the system setting. Ticking or unticking it overrides the system. A choice that matches the system is forgotten, so the page follows the system again.

- The **Programs** picker lists one checkbox per id in `programs`, showing the program's name and its number of days. It is a button that shows the selected names and opens the list. Tapping the button again, tapping outside, or Escape closes it.
  - On a wide screen the list drops down over the page, below the button.
  - On a phone the list opens inside the same box as the button, which grows downward and pushes the page down, with a rule between the button and the list. Closed, it is the button again.
  - The list is grouped by length, shortest first, under headings like `4 weeks` and `1 week`. Within a group, programs are sorted by name.
  - Once a program is ticked, programs that cannot be combined with it are disabled (see Combining programs): with a 4-week program ticked, 1-week and other 4-week programs stay available. Unticking enables them again.
  - A program with a syntax error shows its slug until it is fixed. It has no length, so it sits in its own group at the end, and can only be selected on its own. Its error is shown in place of the plan.
  - No programs selected is allowed. The plan area then reads `No program selected.` On a first visit, the first 4-week program in the list is selected (the first program if there is none). The 4 is a stopgap, `DEFAULT_LENGTH` in `src/main.ts`.
- The **week layout** is a board of seven unnamed boxes, real days 1 to 7 in order: seven columns on a wide screen, seven rows on a phone. Each holds a chip per program day placed on it, showing the program's name and `Day n`, in training order. A chip moves to another real day in two ways:
  - **Drag** it with a mouse, finger or pen (pointer events; HTML drag and drop does not work on touch). A press that moves less than a few pixels is a tap. While dragging, the chip follows the pointer, the real day under it is highlighted, and the page scrolls when the pointer nears the top or bottom of the screen. Dropping outside a real day, or Escape, puts it back.
  - **Tap** it to pick it up (it is highlighted, and the real days show as targets), then tap a real day to put it there. Tapping it again puts it down. With a keyboard, Enter on a chip picks it up, and each box can then be tabbed to (read out as `Day n of the week`) and chosen with Enter.
  - A **Reset** button below the board puts every selected program back to the compact layout. The week layout is hidden when no program is selected.
- The **Rounding** dropdown offers Smart, Closest (the default), Floor and Ceiling, and applies to every weight in the plan. It is labelled with the step, `Rounding (2.5kg)`.
- **Lift rows are grouped by program**, in program order. With more than one program selected, each group opens with the program's name. Only lifts declared in the front matter have a row: primary lifts, then, with Show all the options, the others. With nothing to choose, the step reads `Nothing to choose.`
- **Lift dropdowns** come from the program's front matter. Each lists the lift's options, plus `Custom…`. A lift whose lines have no percentages also lists `None`, last: choosing it leaves the lift out of the plan, and a day or week left with nothing is left out too, like a rest day. A lift with percentages has no `None`, since the program is built around it. Choosing `Custom…` shows a text box. A blank custom name falls back to the placeholder label.
- **Maxes are per lift name**, not per program. Only lifts that have percentages need one; lifts without (like `Accessory 1`) have none. The Initial Maxes step has one row per name, labelled with it, with a number input in kg, in program order and then order of appearance. Two programs using the same lift share one row. With no lift needing a max, the step reads `No lift needs a max.`
- A max belongs to the chosen lift's *name*, not the placeholder: it is stored under `Bench Press`, so switching `Main Lift` to `OHP` shows OHP's max, and switching back restores the bench max. A blank custom name uses the placeholder label as the name.
- A label with percentages but no front matter entry (e.g. `004_squat_basic.program`) still gets a max row, under its label.
- By default only primary lifts get a dropdown. Turning on **Show all the options** (above the lift rows) shows a row for every other lift too, after that program's primary lifts, in the same group. The switch appears only when the program has non-primary lifts. Lifts whose row is hidden keep their choice, and the plan always uses every lift's choice. Every max is always editable, whatever is shown in Lift Selection.
- Choices live in `src/lifts.ts`. A saved choice that is no longer valid for the program falls back to the lift's first option.
- Everything is remembered in `localStorage` under the key `wo-planner`, and restored on load (`src/settings.ts`): the selected programs (by id), rounding, show all the options, whether the configuration is shown, theme, each program's layout, each program's lift choices, the maxes by lift name, each program's AMRAP results by key, each real day's custom exercises text and whether it is custom, and the selected week on a phone, and trainee-mode. A saved program that no longer exists is dropped. If the saved programs can no longer be combined (a file changed), each is kept only if it combines with those kept before it, in saved order. If storage is unavailable or holds junk, the app starts empty.
- **Share program with link** is a button below the box, with a **Share in trainee-mode** checkbox beside it. When ticked, the link opens in trainee-mode (see Sharing a setup). The checkbox is not remembered. It makes a link to this page carrying the setup (see Sharing a setup). On a phone that can share, it opens the share sheet. Otherwise it copies the link, and `Link copied` shows beside the button for two seconds; where copying is not possible, the link shows in a read-only box below the button, selected.
- Saved settings are never migrated. When their shape changes, old data that no longer fits is dropped, and the user starts over for those settings.
- The plan shows as soon as a program is selected. A lift with no max shows its sets and reps without weights.
- A block's note is shown in brackets at the end of the block, after the weight: `6x3 60kg (EMOM)`. When the program has a hint for the note, the note is a button with a dashed underline. Clicking or tapping it opens a small tooltip-style box with the hint, below the note or above it when there is no room, with an arrow pointing at it. The box fits its text, wrapping onto more lines when it is long, and never scrolls. It works the same on a mouse and on a touch screen. Tapping the note again, tapping elsewhere, Escape, or scrolling closes it. On an AMRAP the note sits after the AMRAP's button, not inside it.
- Weights are shown exactly as `plan` returns them. The UI does no rounding or other logic of its own.
- The whole plan is one table. Lift runs down the left, and each week is a column headed `Week 1`, `Week 2`, …. Real days and weeks are in order.
- Each real day with something on it opens with a full-width heading row, `Day 1`, followed by its lifts. Rest days have no heading, and are not counted: the real days used anywhere in the plan are numbered 1, 2, 3… in order, so real days 1, 3 and 5 show as `Day 1`, `Day 2`, `Day 3`. The numbers are the same in every week, and on a phone, even for a week that skips one of those days. A row is one line of one program day on that real day (program, program day and label), and the Lift cell shows the chosen name, once, not in every cell.
- On a phone (640px wide or less) the plan shows one week at a time. Above the table, a row reads `‹  Week 2  ›`, and the buttons step to the previous and next week, disabled at the first and last. The table fills the width and has no header row, since the week is named above it. Day headings and lifts are as on a wide screen, with that week's column only. The selected week starts at the first, and is remembered, one for the whole app. A saved week past the end falls back to the last. On wider screens there are no buttons and every week shows.
- A real day's rows are in training order: program order, then program day, then each program day's lines in order of first appearance across its weeks. Custom exercises come last, in the order written.
- **Custom days.** While the configuration is shown, each day heading has a `Custom?` switch at its right end, flush with the table's edge. Its accessible name is `Custom exercises on Day n`. Turning it on makes the real day custom, opens the Custom Exercises step (pages to it on a phone), and puts the cursor in that day's box. Turning it off leaves the day's custom exercises out of the plan. With the configuration hidden, the switches are not shown.
- **The Custom Exercises step** has a text box per custom day in the plan, in order. Each is labelled with the day's number as the plan shows it, `Day 2`, and after it, in the muted colour, what the programs put on that day (`Bench 3x Basic Day 2, Deadlift 1x Day 1`), or `Only custom exercises`. An empty box shows the example `Face pull 3x15` and `Plank 3x30` on two lines. Errors are listed below the box, `Line 2: write it like "Face pull 3x15" or "Curl 3x8-12"`, in the error colour. The plan follows the text as it is typed. A custom day not in the plan (no program days and no exercises) has no box, and keeps its text.
- A cell holds that lift's blocks for that week, one per line: `4x3 160kg` then `3x6 150kg`. They are plain lines, not a nested table.
- Weights are always kg. Percentages are not shown.
- A block reads `<sets>x<reps>` (`<sets>x<min>-<max>` for a range), with a `+` for AMRAP, followed by ` <weight>kg` when it has a weight: `5x5 150kg`, `1x9+ 160kg`, `4x12`. A single set is not shortened. An estimate has a `?` straight after the reps: `3x9? 112.5kg`. The `?` goes once the AMRAP's reps are recorded.
- An AMRAP block is a button that reads like the rest of the text (a dashed underline hints it can be clicked). Clicking it turns its reps into a number box, where the user types the reps they did.
  - Enter or leaving the box records the reps, Escape drops the change, and an empty box forgets the result. The plan re-renders when the box closes, so later weights move when an action runs.
  - Until reps are recorded, the block is greyed out (a faint colour, lighter than the muted text).
  - A recorded result replaces the target in the text and is bold: `1x8+ 160kg` with 8 in bold. It is always coloured: the success colour (green) when the reps reached the target, and the accent colour (the highlight colour used elsewhere in the app) when they did not.
- A block with no percent (`4x12`, and every custom exercise) can have the weight used recorded, but never has to. After its reps it shows a faint `??kg` with a dashed underline: `4x12 ??kg`. Clicking it turns it into a number box (decimals allowed) followed by `kg`. Enter or leaving the box records the weight, Escape drops the change, and an empty box forgets it. A recorded weight reads `4x12 60kg`, with the number bold and in the accent colour. It is stored with the AMRAP results, under the block's key, and has no effect on the rest of the plan. AMRAPs record reps only.
- A block with no percent whose sets have recorded reps (see Workout mode) shows them in place of its scheme: only the sets with reps recorded, with runs of equal reps joined, then the weight: `2x12 15kg` for two sets of 12, `2x12 1x10 15kg` for two of 12 then one of 10. The reps are bold and coloured like an AMRAP's: the success colour for a run that reached the block's reps (its minimum, for a range), the accent colour otherwise. They are edited in workout mode, not in the table. With no reps recorded the block reads as before.
- A lift with nothing in a week leaves that cell empty.
- A syntax error in the chosen program is shown in place of the plan, with its line number.

### Plan for the example (week 1 and week 4, compact layout, `{ '001:Main Lift': 200 }`)

```js
{
  weeks: [
    { week: 1, days: [
      { day: 1, lines: [
        { program: "001", programDay: 1, label: "Main Lift", blocks: [
          { sets: 5, reps: 5, percent: 75, weight: 150 } ] },
        { program: "001", programDay: 1, label: "Accessory 1", blocks: [
          { sets: 4, reps: 12 } ] },
      ]},
      { day: 2, lines: [
        { program: "001", programDay: 2, label: "Main Lift", blocks: [
          { sets: 1, reps: 8, percent: 50, weight: 100 },
          { sets: 1, reps: 6, percent: 60, weight: 120 },
          { sets: 2, reps: 4, percent: 70, weight: 140 },
          { sets: 2, reps: 3, percent: 80, weight: 160 } ] },
      ]},
      { day: 3, lines: [
        { program: "001", programDay: 3, label: "Main Lift", blocks: [
          { sets: 1, reps: 9, percent: 80, weight: 160, amrap: true, onSuccess: "increase-max", key: "1.3.Main Lift.0" } ] },
      ]},
    ]},
    // weeks 2 and 3 follow the same shape
    { week: 4, days: [
      { day: 1, lines: [ /* … */ ] },
      { day: 2, lines: [ /* … */ ] },
      { day: 3, lines: [
        { program: "001", programDay: 3, label: "Main Lift", blocks: [
          { sets: 1, reps: 5, percent: 85, weight: 170, amrap: true, onSuccess: "increase-max", key: "4.3.Main Lift.0" } ] },
      ]},
    ]},
  ],
}
```

## Sharing a setup

A link carries a setup: the selected programs, their layouts and lift choices, the custom exercises, the rounding, and optionally trainee-mode. It does not carry maxes, AMRAP results or anything else; whoever opens it keeps their own. Links are made and read by `src/share.ts` (`toLink`, `fromLink`), and nothing leaves the browser.

The setup is the query string of the page's address:

```
?s=1f.001-135-1_.003-6-1&c=Hammer+curl&e1=Face+pull+3x15%0ACurl+3x8-12
```

- `s` is the format version (`1`), then the rounding as one letter (`s`mart, `c`losest, `f`loor, ceiling `u`p), left out when it is the default, then each selected program after a `.`.
- A program is its id, `-`, the real day of each of its days in order (one digit each, 1-7), then `-` and its lift choices, left out when every choice is the default.
- Lift choices are one character per declared lift, in front matter order: the option's index in base 36 (`0`-`9`, then `a`-`z`), `_` for a custom name, or `*` for none. Trailing `0`s are left out.
- `c` is repeated, once per `_`, in order: the custom names.
- `t=1` is present when the link opens in trainee-mode, and left out otherwise.
- `e` and a real day (`e1` to `e7`) holds that day's custom exercises, one per line, written `<name> <sets>x<reps>` (`<sets>x<min>-<max>` for a range). A link carries the custom exercises in the plan: those of custom days, without the lines that have errors, rewritten in that form. A day with none has no `e`. See Custom exercises.
- The example: Floor rounding; program 001 on real days 1, 3 and 5, its first lift on option 1 and its second a custom name, `Hammer curl`; program 003 on real day 6, its lift on option 1; Face pull 3x15 and Curl 3x8-12 on real day 1.

Opening a link:

- `fromLink` refuses a link with another version (`This link is from another version of the app, and can't be opened.`), one it can't read, or one whose programs are missing, broken, that cannot be combined, whose layouts don't fit them, or whose custom exercises have a line with an error (`This link can't be opened.`). Other parameters, `e8` among them, are ignored. A choice index the lift doesn't have, or `*` on a lift that can't be none, falls back to the default, as saved choices do. The message shows in a bar above the plan, with an **OK** button.
- A good link with nothing saved yet (a first visit) is used straight away. Otherwise the bar asks first: `This link has a setup for Bench 3x Basic, Deadlift 1x. Using it replaces your programs, their layout and lift choices, custom exercises, and the rounding.` with **Use it** and **Keep mine**.
- Using it replaces the selected programs, their layouts and choices, the custom exercises, and the rounding, and is saved. A link with `t=1` also puts the app in trainee-mode; a link without it leaves the mode as it was. The link's custom days become the only custom days, each with its exercises as the text; the text of every other day is dropped. If a lift then has no max, the configuration opens on Initial Maxes.
- Either way the query string is removed from the address, so a reload does not ask again.
