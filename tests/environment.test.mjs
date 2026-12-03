import test from 'node:test'
import assert from 'node:assert/strict'

import {
  FIELDS,
  Config,
  apply,
  isDeveloperExecution,
  presentEnvironment,
  readEnvironment,
} from '../lib/environment.js'

/** Build the smallest host context the environment plugin touches. */
function fakeContext(entryId = 'software-developer-environment', agentPresets = undefined) {
  const shellEnv = {}
  const services = {}
  const listeners = {}
  const effects = []
  const ctx = {
    fiber: { entry: { options: { id: entryId } } },
    logger: { warn: () => {} },
    get(name) {
      return name === 'agentPresets' ? agentPresets : undefined
    },
    shellEnv: {
      register(contributor) {
        shellEnv.contributor = contributor
        return () => {}
      },
    },
    provide(name, value) {
      services[name] = value
      return () => {}
    },
    on(event, listener) {
      listeners[event] = listener
      return () => {}
    },
    effect(fn) {
      const disposer = fn()
      effects.push(disposer)
      return () => { if (typeof disposer === 'function') disposer() }
    },
  }
  return { ctx, shellEnv, services, listeners, effects }
}

test('declares the five project fields in display order', () => {
  assert.deepEqual(FIELDS.map(field => field.key), [
    'projectName',
    'projectDescription',
    'projectPath',
    'gitRepositoryUrl',
    'gitBranch',
  ])
  assert.deepEqual(FIELDS.map(field => field.env), [
    'DSH_DEV_PROJECT_NAME',
    'DSH_DEV_PROJECT_DESCRIPTION',
    'DSH_DEV_PROJECT_PATH',
    'DSH_DEV_GIT_REMOTE_URL',
    'DSH_DEV_GIT_BRANCH',
  ])
})

test('projects configured fields onto trimmed DSH_DEV_* values', () => {
  const config = Config({
    projectName: '  订单中心  ',
    projectDescription: '  统一订单与履约  ',
    projectPath: ' /home/me/work/order-center ',
    gitRepositoryUrl: ' git@github.com:team/order-center.git ',
    gitBranch: ' feature/order-export ',
  })
  const values = readEnvironment(config)

  assert.equal(values.DSH_DEV_PROJECT_NAME, '订单中心')
  assert.equal(values.DSH_DEV_PROJECT_DESCRIPTION, '统一订单与履约')
  assert.equal(values.DSH_DEV_PROJECT_PATH, '/home/me/work/order-center')
  assert.equal(values.DSH_DEV_GIT_REMOTE_URL, 'git@github.com:team/order-center.git')
  assert.equal(values.DSH_DEV_GIT_BRANCH, 'feature/order-export')
})

test('registers one shell-env contributor owning every declared key', () => {
  const { ctx, shellEnv } = fakeContext()
  apply(ctx, Config({ projectName: 'Alpha', projectPath: '/home/me/work/alpha' }))

  assert.equal(shellEnv.contributor.name, 'software-developer')
  assert.deepEqual(
    Object.keys(shellEnv.contributor.variables).sort(),
    FIELDS.map(field => field.env).sort(),
  )
  const resolved = shellEnv.contributor.resolve()
  assert.equal(resolved.DSH_DEV_PROJECT_NAME, 'Alpha')
  assert.equal(resolved.DSH_DEV_PROJECT_PATH, '/home/me/work/alpha')
  // Unset fields stay absent rather than becoming empty strings.
  assert.equal(Object.hasOwn(resolved, 'DSH_DEV_GIT_BRANCH'), false)
})

test('scopes shell values to developer sessions', () => {
  const registry = { presetForSession: session => session.preset }
  const { ctx, shellEnv } = fakeContext('software-developer-environment', registry)
  apply(ctx, Config({ projectName: 'Alpha', projectPath: '/home/me/work/alpha' }))

  const developer = shellEnv.contributor.resolve({ agent: { session: { preset: 'developer' } } })
  assert.equal(developer.DSH_DEV_PROJECT_NAME, 'Alpha')
  const other = shellEnv.contributor.resolve({ agent: { session: { preset: 'standard' } } })
  assert.deepEqual(other, {})
  // A command with no calling agent cannot be attributed to the developer preset.
  assert.deepEqual(shellEnv.contributor.resolve({}), {})
})

test('isDeveloperExecution keeps the historical behavior without a preset registry', () => {
  const { ctx } = fakeContext()
  assert.equal(isDeveloperExecution(ctx, {}), true)

  const registry = { presetForSession: session => session.preset }
  const scoped = fakeContext('software-developer-environment', registry).ctx
  assert.equal(isDeveloperExecution(scoped, { agent: { session: { preset: 'developer' } } }), true)
  assert.equal(isDeveloperExecution(scoped, { agent: { session: { preset: 'tester' } } }), false)
  assert.equal(isDeveloperExecution(scoped, {}), false)
})

test('provides the developerEnvironment service with live values', () => {
  const { ctx, services } = fakeContext()
  apply(ctx, Config({ projectName: 'Alpha', projectPath: '/home/me/work/alpha' }))

  const service = services.developerEnvironment
  assert.equal(service.read().values.DSH_DEV_PROJECT_NAME, 'Alpha')
  assert.equal(service.publicValues().DSH_DEV_PROJECT_PATH, '/home/me/work/alpha')
})

test('notifies environment listeners only for its own settings namespace', () => {
  const { ctx, services, listeners } = fakeContext()
  apply(ctx, Config({ projectName: 'Alpha' }))

  let changed = 0
  const off = services.developerEnvironment.onChange(() => { changed += 1 })
  listeners['settings/document-updated']('another-plugin')
  assert.equal(changed, 0)
  listeners['settings/document-updated']('software-developer-environment')
  assert.equal(changed, 1)
  off()
  listeners['settings/document-updated']('software-developer-environment')
  assert.equal(changed, 1)
})

test('filters empty values for the shell', () => {
  assert.deepEqual(
    presentEnvironment({ A: 'x', B: '', C: 'y' }),
    { A: 'x', C: 'y' },
  )
  const config = Config({})
  assert.deepEqual(presentEnvironment(readEnvironment(config)), {})
})
