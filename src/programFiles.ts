// Program file names -> programs by id. See "Program files" in specs/PROGRAM.md.
// A file is `NNN_slug.program`: the number is the program's id, the slug only names the file for people.

export interface ProgramFile {
  slug: string
  text: string
}

const FILE_NAME = /^(?:.*\/)?(\d{3})_([^/]+)\.program$/

/** Files by path -> programs by id. Throws on a badly named file or a number used twice. */
export function programFiles(files: Record<string, string>): Record<string, ProgramFile> {
  const programs: Record<string, ProgramFile> = {}
  for (const [path, text] of Object.entries(files)) {
    const match = FILE_NAME.exec(path)
    if (!match) throw new Error(`${path}: a program file name must be a three-digit number, "_" and a name, like 001_bench.program`)
    const [, id, slug] = match
    if (programs[id]) throw new Error(`${path}: program number ${id} is used by both ${programs[id].slug} and ${slug}`)
    programs[id] = { slug, text }
  }
  return programs
}
