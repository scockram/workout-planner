// Every *.program file in this folder, as raw text, keyed by id (the file's number, see programFiles).
// Vite resolves the glob at build time, so adding a program means adding a file.
import { programFiles } from '../programFiles.ts'

const files = import.meta.glob<string>('./*.program', { query: '?raw', import: 'default', eager: true })

export const programs = programFiles(files)
