# wo-plan-builder

A small app that turns a current max into a multi-week training plan. These are the words used for its screen and its two ways of being used.

## Language

**Plan table**:
The table of the whole plan: a row per lift, a column per week, grouped under a heading for each training day. It is the main thing on the page, and where results are recorded.
_Avoid_: Schedule, grid, plan view

**Planning section**:
Everything under the plan table: the Plan switch and Dark mode switch, the configuration panel, and the action buttons.
_Avoid_: Settings, sidebar, footer

**Configuration panel**:
The box in the planning section where a plan is set up: the setup steps, then the rounding choice.
_Avoid_: Settings panel, options, preferences

**Action buttons**:
The buttons below the configuration panel that act on the plan as a whole: sharing a link, exporting the block, starting a new block.
_Avoid_: Toolbar, footer buttons

**Planning-mode**:
The state of the app while the Plan switch is on, so the configuration panel and action buttons are shown. It is separate from trainer-mode and trainee-mode, and either can be in it. Some things need both: the plan table's per-day `Custom?` switches show only in planning-mode and trainer-mode.
_Avoid_: Edit mode, settings open, configuration shown

**Workout mode**:
The full-screen view opened by a day's Track button, where the user records what they did on that day. Not to be confused with trainer-mode and trainee-mode.
_Avoid_: Tracking mode, session view

**Trainer-mode**:
The default mode. The whole planning section is available, for someone who designs the plan.
_Avoid_: Coach mode, edit mode, admin mode

**Trainee-mode**:
The mode for someone who follows a plan made by someone else. The configuration panel shows only the initial maxes, and the share controls are gone. Entered by opening a link shared in trainee-mode, or by a secret gesture.
_Avoid_: Athlete mode, view mode, read-only mode
