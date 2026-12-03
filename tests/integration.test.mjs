import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, substituteEnvPlaceholders } from '../lib/skills.js'

/** Build the host surface the skill provider touches. */
function fakeContext(service) {
  const state = { factory: undefined, controls: [], listeners: [], invalidations: 0 }
  const ctx = {
    skills: {
      registerProvider(create) {
        state.factory = create
        return () => {}
      },
    },
    get(name) {
      return name === 'developerEnvironment' ? service : undefined
    },
    inject(_deps, callback) {
      if (service === undefined) return undefined
      return callback({
        developerEnvironment: service,
        effect(fn) {
          return fn()
        },
      })
    },
  }
  return { ctx, state }
}

function fakeService() {
  const values = {
    DSH_DEV_PROJECT_NAME: '订单中心',
    DSH_DEV_PROJECT_DESCRIPTION: '统一订单与履约',
    DSH_DEV_PROJECT_PATH: '/home/me/work/order-center',
    DSH_DEV_GIT_REMOTE_URL: 'git@github.com:team/order-center.git',
    DSH_DEV_GIT_BRANCH: 'feature/order-export',
  }
  const listeners = []
  return {
    read: () => ({ values }),
    publicValues: () => values,
    onChange(listener) {
      listeners.push(listener)
      return () => {
        const index = listeners.indexOf(listener)
        if (index !== -1) listeners.splice(index, 1)
      }
    },
    notify() {
      for (const listener of [...listeners]) listener()
    },
  }
}

test('registered skill bodies resolve project placeholders from developerEnvironment', async () => {
  const service = fakeService()
  const { ctx, state } = fakeContext(service)
  apply(ctx)

  assert.equal(typeof state.factory, 'function')
  const control = { invalidate: () => { state.invalidations += 1 } }
  const provider = state.factory(control)
  const candidates = await provider.list({})
  const projectContext = candidates.find(candidate => candidate.name === 'project-context')
  assert.ok(projectContext, 'project-context skill is packaged')

  const definition = await provider.get(projectContext, {})
  assert.match(definition.content, /订单中心/)
  assert.match(definition.content, /\/home\/me\/work\/order-center/)
  assert.match(definition.content, /feature\/order-export/)
  assert.doesNotMatch(definition.content, /\$\{DSH_DEV_PROJECT_NAME\}/)

  // A settings write reaches the provider through the service signal.
  service.notify()
  assert.equal(state.invalidations, 1)
})

test('registers the provider even when the environment plugin is absent', async () => {
  const { ctx, state } = fakeContext(undefined)
  apply(ctx)
  const provider = state.factory({ invalidate: () => {} })
  const candidates = await provider.list({})
  const projectContext = candidates.find(candidate => candidate.name === 'project-context')
  const definition = await provider.get(projectContext, {})
  // Without the service the placeholder is left for the model to notice.
  assert.match(definition.content, /\$\{DSH_DEV_PROJECT_NAME\}/)
})

test('substitutes known keys, marks empty ones, and leaves unknown placeholders alone', () => {
  assert.equal(
    substituteEnvPlaceholders('项目 ${DSH_DEV_PROJECT_NAME} / ${UNKNOWN}', {
      DSH_DEV_PROJECT_NAME: 'Alpha',
      DSH_DEV_PROJECT_PATH: '',
    }),
    '项目 Alpha / ${UNKNOWN}',
  )
  assert.equal(
    substituteEnvPlaceholders('路径 ${DSH_DEV_PROJECT_PATH}', { DSH_DEV_PROJECT_PATH: '' }),
    '路径 （未配置）',
  )
  // Shell-style references are not placeholders; the model uses them in commands.
  assert.equal(
    substituteEnvPlaceholders('echo $DSH_DEV_PROJECT_PATH', { DSH_DEV_PROJECT_PATH: 'x' }),
    'echo $DSH_DEV_PROJECT_PATH',
  )
})
