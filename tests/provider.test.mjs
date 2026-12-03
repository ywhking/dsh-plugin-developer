import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { apply, createProvider, parseFrontmatter } from '../lib/skills.js'

const here = dirname(fileURLToPath(import.meta.url))
const fixtures = join(here, 'fixtures', 'skills')
const packageRoot = join(here, '..')

test('lists valid directory-bundle skills with parsed routing metadata', async () => {
  const provider = createProvider(fixtures)
  const candidates = await provider.list({})

  assert.deepEqual(candidates.map((candidate) => candidate.name), ['alpha-skill', 'beta-skill'])

  const alpha = candidates[0]
  assert.equal(alpha.description, 'Use when testing alpha: retrieval')
  assert.equal(alpha.whenToUse, 'Alpha scenarios')
  assert.equal(alpha.provider, 'dsh-software-developer')
  assert.equal(alpha.rank, 550)
  assert.equal(alpha.source, 'bundled')
  assert.deepEqual(alpha.invocation, { modelInvocable: true, userInvocable: true })
  assert.equal(alpha.locator, join(fixtures, 'alpha-skill'))
  assert.equal(alpha.path, join(fixtures, 'alpha-skill', 'SKILL.md'))
})

test('honours the optional invocation switches in frontmatter', async () => {
  const provider = createProvider(fixtures)
  const candidates = await provider.list({})
  const beta = candidates.find((candidate) => candidate.name === 'beta-skill')

  assert.deepEqual(beta.invocation, { modelInvocable: false, userInvocable: false })
  assert.equal(beta.whenToUse, undefined)
})

test('skips files without frontmatter, invalid names, and flat skill files', async () => {
  const provider = createProvider(fixtures)
  const candidates = await provider.list({})

  assert.deepEqual(candidates.map((candidate) => candidate.name), ['alpha-skill', 'beta-skill'])
})

test('loads the body on demand and bases relative resources on the skill directory', async () => {
  const provider = createProvider(fixtures)
  const [alpha] = await provider.list({})
  const definition = await provider.get(alpha, {})

  assert.equal(definition.name, 'alpha-skill')
  assert.equal(definition.content.trim(), '# Alpha\n\nAlpha body.')
  assert.deepEqual(definition.resourceBase, { kind: 'directory', path: join(fixtures, 'alpha-skill') })
  assert.equal(definition.provider, 'dsh-software-developer')
})

test('returns no definition when the skill file disappeared after discovery', async () => {
  const provider = createProvider(fixtures)
  const [alpha] = await provider.list({})
  const missing = { ...alpha, path: join(fixtures, 'alpha-skill', 'GONE.md') }

  assert.equal(await provider.get(missing, {}), undefined)
})

test('returns no definition when the skill name changed after discovery', async () => {
  const provider = createProvider(fixtures)
  const [alpha] = await provider.list({})
  const definition = await provider.get({ ...alpha, name: 'renamed-skill' }, {})

  assert.equal(definition, undefined)
})

test('parses quoted scalars, colons, and boolean switches', () => {
  const parsed = parseFrontmatter([
    '---',
    'name: sample-skill',
    'description: "Use when the description: contains a colon"',
    'user-invocable: off',
    '---',
    '# Body',
    '',
    'Hello.',
  ].join('\n'))

  assert.equal(parsed.metadata.name, 'sample-skill')
  assert.equal(parsed.metadata.description, 'Use when the description: contains a colon')
  assert.equal(parsed.metadata['user-invocable'], 'off')
  assert.equal(parsed.body.trim(), '# Body\n\nHello.')
})

test('treats a missing skills directory as an empty catalog', async () => {
  const provider = createProvider(join(fixtures, 'does-not-exist'))
  assert.deepEqual(await provider.list({}), [])
})

test('registers one provider on ctx.skills', () => {
  const registrations = []
  const ctx = {
    skills: {
      registerProvider(factory) {
        registrations.push(factory)
      },
    },
    get: () => undefined,
    inject: () => undefined,
  }

  apply(ctx)

  assert.equal(registrations.length, 1)
  const provider = registrations[0]()
  assert.equal(provider.name, 'dsh-software-developer')
})

test('the packaged catalog is non-empty and every entry is a loadable directory bundle', async () => {
  const provider = createProvider(join(packageRoot, 'skills'))
  const candidates = await provider.list({})

  assert.ok(candidates.length >= 13, `expected at least 13 skills, got ${candidates.length}`)
  for (const candidate of candidates) {
    assert.match(candidate.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.match(candidate.description, /^Use when /)
    const definition = await provider.get(candidate, {})
    assert.ok(definition, `skill ${candidate.name} should load`)
    assert.ok(definition.content.trim().length > 0, `skill ${candidate.name} should have a body`)
  }
})
