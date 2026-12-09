// Every *.program file in this folder, as raw text, keyed by id (the filename without its extension).
// Vite resolves the glob at build time, so adding a program means adding a file.
const files = import.meta.glob<string>('./*.program', { query: '?raw', import: 'default', eager: true })

export const programs = Object.fromEntries(
  Object.entries(files).map(([path, text]) => [path.slice(2, -'.program'.length), text]),
)
