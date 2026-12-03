// Validate every packaged skill before release. This is the structural gate
// that keeps the shipped catalog loadable: a skill the registry drops is worse
// than no skill, because the model cannot tell absence from a typo.
//
// Checks:
//   - <dir>/SKILL.md parses as YAML-ish frontmatter
//   - name is present, kebab-case, unique, and equals its directory name
//   - description is present, routing-shaped ("Use when..."), <= 1024 chars
//   - body stays under the 8192-character tool-result pruner threshold used by
//     the shipped standard preset
//
// Run with `npm run verify`.

import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseFrontmatter } from '../lib/skills.js'

const here = dirname(fileURLToPath(import.meta.url))
const skillsRoot = join(here, '..', 'skills')
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DESCRIPTION_MAX = 1024
const BODY_MAX = 8192

const errors = []
const seen = new Map()
const rows = []

let entries
try {
  entries = await readdir(skillsRoot, { withFileTypes: true })
} catch (error) {
  errors.push(`cannot read skills directory ${skillsRoot}: ${error.message}`)
  entries = []
}

entries.sort((left, right) => left.name.localeCompare(right.name))

for (const entry of entries) {
  if (!entry.isDirectory()) continue
  const dir = entry.name
  const file = join(skillsRoot, dir, 'SKILL.md')

  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    errors.push(`${dir}: cannot read SKILL.md (${error.message})`)
    continue
  }

  const parsed = parseFrontmatter(text)
  if (parsed === null) {
    errors.push(`${dir}: SKILL.md has no well-formed frontmatter block`)
    continue
  }

  const { name, description } = parsed.metadata
  if (name === undefined || !SKILL_NAME.test(name)) {
    errors.push(`${dir}: frontmatter name is missing or not kebab-case (${String(name)})`)
    continue
  }
  if (name !== dir) errors.push(`${dir}: frontmatter name "${name}" does not match its directory`)
  if (seen.has(name)) errors.push(`${dir}: duplicate skill name "${name}" (also in ${seen.get(name)})`)
  seen.set(name, dir)

  if (description === undefined || description.trim() === '') {
    errors.push(`${dir}: description is required`)
  } else {
    if (!description.startsWith('Use when')) {
      errors.push(`${dir}: description must start with "Use when" (got "${description.slice(0, 40)}...")`)
    }
    if (description.length > DESCRIPTION_MAX) {
      errors.push(`${dir}: description is ${description.length} chars (max ${DESCRIPTION_MAX})`)
    }
  }

  const bodyLength = [...parsed.body].length
  if (bodyLength === 0) errors.push(`${dir}: body is empty`)
  if (bodyLength > BODY_MAX) {
    errors.push(`${dir}: body is ${bodyLength} chars (max ${BODY_MAX}, the preset's pruner threshold)`)
  }

  rows.push({ name, body: bodyLength, description: description?.length ?? 0 })
}

if (errors.length > 0) {
  console.error(`✖ ${errors.length} skill verification error(s):`)
  for (const error of errors) console.error(`  - ${error}`)
  process.exitCode = 1
} else {
  console.log(`✔ ${rows.length} skills verified`)
  for (const row of rows) {
    console.log(`  ${row.name.padEnd(28)} body=${String(row.body).padStart(4)}  description=${row.description}`)
  }
}
