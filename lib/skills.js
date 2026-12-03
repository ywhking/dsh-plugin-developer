// dsh-software-developer: packaged software-engineering skills for the
// DeepSeek Harness.
//
// This is the bundle's skills half, loaded by the preset row
// `dsh-software-developer/skills`. It registers one skill provider into the
// layer of the context that mounts it. The bundle patch mounts it inside the
// `developer` agent preset, so the registry files the registration into that
// preset's layer and only sessions running the preset see these skills.
//
// When the `software-developer-environment` plugin is composed, loaded bodies
// pass through `substituteEnvPlaceholders`, so `${DSH_DEV_*}` in a skill
// resolves from the Web-editable project settings. A settings write
// invalidates the skill cache through the `developerEnvironment` change
// signal.
//
// The provider protocol mirrors @deepseek-ai/dsh-skill-filesystem:
//   - list()  discovers directory-bundle candidates (name/description from
//     YAML frontmatter, body left unread until requested)
//   - get()   parses the winning candidate's SKILL.md and returns the full
//     definition with a directory resource base for relative references
//
// Only the scalar frontmatter fields DSH skill discovery consumes are parsed
// (name, description, whenToUse, disable-model-invocation, user-invocable);
// the resolver deliberately stays dependency-free so a plain `link:` checkout
// installs without a build step.

import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Canonical plugin and skill-provider name. */
const name = 'dsh-software-developer'

/** Host services this plugin needs before it activates. */
const inject = ['skills']

/**
 * Registry precedence for packaged skill providers: below the user roots
 * (400/500) and above the bundled root (600). Project, custom, and user skills
 * therefore still win a name collision.
 */
const PACKAGED_SKILL_RANK = 550

/** Prompt-visible origin bucket for these skills. */
const SOURCE = 'bundled'

/** Absolute path to this package's own `skills/` directory. */
const DEFAULT_SKILLS_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills')

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TRUE_VALUES = new Set(['true', 'yes', 'on', '1'])
const FALSE_VALUES = new Set(['false', 'no', 'off', '0'])

/** `${DSH_DEV_*}` placeholders a skill body may carry. */
const ENV_PLACEHOLDER = /\$\{([A-Z][A-Z0-9_]*)\}/g

/** Rendered when a known setting has not been configured yet. */
const UNCONFIGURED = '（未配置）'

/**
 * Resolve `${DSH_DEV_*}` placeholders from the developer environment.
 *
 * Only keys the environment actually declares are replaced, so unrelated
 * `${...}` text is left alone. A known key with an empty value becomes
 * {@link UNCONFIGURED}. Shell-style `$DSH_DEV_*` references are untouched so
 * the model can still use them in commands.
 *
 * @param {string} text - Skill body or other template text.
 * @param {Record<string, string>} values - Current `DSH_DEV_*` values.
 * @returns {string} Text with known placeholders resolved.
 */
export function substituteEnvPlaceholders(text, values) {
  if (typeof text !== 'string') return text
  return text.replace(ENV_PLACEHOLDER, (match, key) => {
    if (!Object.hasOwn(values, key)) return match
    return values[key] === '' ? UNCONFIGURED : values[key]
  })
}

/**
 * Parse the YAML frontmatter block of a SKILL.md into metadata plus body.
 *
 * Handles the flat `key: value` scalars this package's skills use. Values may
 * be single- or double-quoted, so a colon inside a description is safe.
 * Nested mappings and block scalars are intentionally unsupported; a skill
 * needing them should ship its details in the markdown body instead.
 *
 * @param {string} text - Raw skill file contents.
 * @returns {{ metadata: Record<string, string>, body: string } | null}
 *   Parsed metadata and the markdown body after the closing fence, or null
 *   when the file has no well-formed frontmatter block.
 */
export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/)
  if (lines[0] !== '---') return null
  let end = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === '---') {
      end = index
      break
    }
  }
  if (end === -1) return null

  const metadata = {}
  for (const rawLine of lines.slice(1, end)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    const separator = line.indexOf(':')
    if (separator <= 0) continue
    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()
    if (value.length >= 2) {
      const first = value[0]
      const last = value[value.length - 1]
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        value = value.slice(1, -1)
      }
    }
    metadata[key] = value
  }

  const body = lines.slice(end + 1).join('\n').replace(/^\n+/, '')
  return { metadata, body }
}

/**
 * Resolve a strict YAML-ish boolean, the grammar `dsh-skill-filesystem` uses.
 * @param {string | undefined} value - Raw frontmatter scalar.
 * @returns {boolean | undefined | null} Parsed boolean, undefined when absent,
 *   or null when the spelling is invalid (the caller drops that skill).
 */
function parseBoolean(value) {
  if (value === undefined) return undefined
  const normalized = value.trim().toLowerCase()
  if (TRUE_VALUES.has(normalized)) return true
  if (FALSE_VALUES.has(normalized)) return false
  return null
}

/**
 * Parse one SKILL.md into the fields this provider and the registry validate.
 * @param {string} skillFile - Absolute path to the SKILL.md file.
 * @param {AbortSignal | undefined} [signal] - Optional cancellation.
 * @returns {Promise<{
 *   name: string,
 *   description: string,
 *   whenToUse?: string,
 *   metadata: Record<string, string>,
 *   invocation: { modelInvocable: boolean, userInvocable: boolean },
 *   content: string,
 * } | undefined>} Parsed skill, or undefined when absent, unreadable, or invalid.
 */
async function parseSkillFile(skillFile, signal) {
  if (signal?.aborted) return undefined
  let text
  try {
    text = await readFile(skillFile, 'utf8')
  } catch {
    return undefined
  }
  if (signal?.aborted) return undefined

  const parsed = parseFrontmatter(text)
  if (parsed === null) return undefined

  const skillName = parsed.metadata.name
  const description = parsed.metadata.description
  if (skillName === undefined || !SKILL_NAME.test(skillName)) return undefined
  if (description === undefined || description.trim() === '') return undefined

  const disableModel = parseBoolean(parsed.metadata['disable-model-invocation'])
  const userInvocable = parseBoolean(parsed.metadata['user-invocable'])
  // A rejected spelling drops the whole skill rather than silently allowing a
  // surface the author tried to switch off.
  if (disableModel === null || userInvocable === null) return undefined

  const whenToUse = parsed.metadata.whenToUse
  return {
    name: skillName,
    description,
    ...(whenToUse !== undefined && whenToUse !== '' ? { whenToUse } : {}),
    metadata: parsed.metadata,
    invocation: {
      modelInvocable: disableModel !== true,
      userInvocable: userInvocable !== false,
    },
    content: parsed.body,
  }
}

/**
 * Discover this root's directory-bundle skills. Only `<root>/<name>/SKILL.md`
 * is recognized; flat `<name>.md` files and nested trees are ignored, matching
 * the shipped filesystem provider's bundle form.
 * @param {string} skillsRoot - Absolute path to the skills directory.
 * @param {AbortSignal | undefined} [signal] - Optional cancellation.
 * @returns {Promise<Array<Record<string, unknown>>>} Candidate list for the registry.
 */
async function discoverCandidates(skillsRoot, signal) {
  let entries
  try {
    entries = await readdir(skillsRoot, { withFileTypes: true })
  } catch {
    return []
  }

  entries.sort((left, right) => left.name.localeCompare(right.name))
  const candidates = []
  for (const entry of entries) {
    if (signal?.aborted) break
    if (!entry.isDirectory()) continue
    const skillDir = join(skillsRoot, entry.name)
    const skillFile = join(skillDir, 'SKILL.md')
    const parsed = await parseSkillFile(skillFile, signal)
    if (parsed === undefined) continue
    candidates.push(toCandidate(parsed, skillDir, skillFile))
  }
  return candidates
}

/**
 * Build the registry-facing candidate record for one parsed skill.
 * @param {Awaited<ReturnType<typeof parseSkillFile>>} parsed - Parsed skill.
 * @param {string} skillDir - The skill bundle directory (resource base).
 * @param {string} skillFile - Absolute SKILL.md path.
 * @returns {Record<string, unknown>} Candidate record.
 */
function toCandidate(parsed, skillDir, skillFile) {
  return {
    name: parsed.name,
    description: parsed.description,
    ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
    invocation: parsed.invocation,
    source: SOURCE,
    provider: name,
    rank: PACKAGED_SKILL_RANK,
    locator: skillDir,
    path: skillFile,
    metadata: parsed.metadata,
  }
}

/**
 * Create a skill provider over one skills directory.
 *
 * Exported for tests; production code uses the package's own `skills/` root.
 * @param {string} skillsRoot - Absolute path to the skills directory.
 * @param {{ providerName?: string, resolveContent?: (text: string) => string }} [options]
 *   Provider label override and an optional body resolver used for env placeholders.
 * @returns {{
 *   name: string,
 *   list: (options?: { signal?: AbortSignal }) => Promise<Array<Record<string, unknown>>>,
 *   get: (candidate: { path: string, name: string, locator: string }, options?: { signal?: AbortSignal }) => Promise<Record<string, unknown> | undefined>,
 * }} Provider object matching `ctx.skills.registerProvider`.
 */
export function createProvider(skillsRoot, options = {}) {
  const providerName = options.providerName ?? name
  const resolveContent = options.resolveContent
  return {
    name: providerName,
    async list(lookup = {}) {
      return discoverCandidates(skillsRoot, lookup.signal)
    },
    async get(candidate, lookup = {}) {
      const parsed = await parseSkillFile(candidate.path, lookup.signal)
      if (parsed === undefined || parsed.name !== candidate.name) return undefined
      return {
        name: parsed.name,
        description: parsed.description,
        ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
        invocation: parsed.invocation,
        source: SOURCE,
        provider: providerName,
        resourceBase: { kind: 'directory', path: candidate.locator },
        path: candidate.path,
        metadata: parsed.metadata,
        content: resolveContent === undefined ? parsed.content : resolveContent(parsed.content),
      }
    },
  }
}

/**
 * Register the packaged software-development skill provider on `ctx.skills`.
 *
 * Skill bodies are loaded on demand. When the developer environment plugin is
 * composed, each body's `${DSH_DEV_*}` placeholders resolve from its live
 * values; a settings write invalidates the registry's cache so the next load
 * sees the new project. Without the environment plugin the provider still
 * works, with placeholders left intact.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
function apply(ctx) {
  /** Provider control from the latest registration, used for cache invalidation. */
  let control
  ctx.skills.registerProvider((providerControl) => {
    control = providerControl
    return createProvider(DEFAULT_SKILLS_ROOT, {
      resolveContent: (text) => {
        const service = ctx.get('developerEnvironment')
        if (service === undefined) return text
        return substituteEnvPlaceholders(text, service.read().values)
      },
    })
  })

  // A settings write changes the live environment; cached skill definitions
  // must not keep serving the previous project's values.
  ctx.inject(['developerEnvironment'], (child) => {
    const off = child.developerEnvironment.onChange(() => control?.invalidate())
    child.effect(() => off, 'software-developer: skill cache invalidation')
  })
}

export { apply, name, inject }
export default { apply, name, inject }
