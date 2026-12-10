# wo-plan-builder

A small app: enter a current max for a lift, get a multi-week training plan from a program written in a text DSL.

The DSL and the data models are the core of the app. Read [`specs/PROGRAM.md`](specs/PROGRAM.md) before touching the parser, the Program or Plan shapes, the planner, or the program files in `src/programs/`. It is the source of truth; change the spec first when behaviour changes.

# Glossary

Read [`GLOSSARY.md`](GLOSSARY.md) for the words used for the screen and the two modes (plan table, planning section, configuration panel, action buttons, workout mode, planning-mode, trainer-mode, trainee-mode). Use them in code, copy and conversation.

# Saved settings

Settings saved in `localStorage` (`src/settings.ts`) are never migrated. When their shape changes, change it and let old data that no longer fits be dropped. Don't write migration or backward-compatibility code for saved settings, and delete any you find. Loading must still never throw on junk.

# Styling

Read [`docs/LLM_UI_SMELLS.md`](docs/LLM_UI_SMELLS.md) before changing any markup, CSS, or user-facing copy, and follow it. All styling lives in `src/style.css`, built on the colour variables at its top; light and dark themes come from those variables, so new colours go there, never inline.
