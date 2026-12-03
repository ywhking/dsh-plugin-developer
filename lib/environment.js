// dsh-software-developer: the developer's project workspace configuration.
//
// This is the bundle's configuration half. It owns one Config schema — the
// fields the Web settings page edits — and projects that schema into two
// consumers:
//
//   1. `ctx.shellEnv`: trusted, per-command `DSH_DEV_*` values for the agent's
//      shell tools. The registry is the Harness-sanctioned way to add managed
//      environment facts; ambient `DSH_*` values are discarded before each
//      command, so a configured value here is the only source the model sees.
//   2. `developerEnvironment`, a small host service read by the skill provider
//      when a skill body is loaded. It exposes the live values and a change
//      signal so cached skill bodies invalidate when a setting changes.
//
// Config fields are `.volatile()` because the settings service only projects
// volatile fields into editable forms. Every leaf defaults to an empty string
// so an untouched install still renders complete inputs.
//
// Keep this file's import list minimal: `@deepseek-ai/schemastery` is the one
// runtime dependency, pinned to the DSH release's version so the serialized
// schema the Web UI rehydrates stays compatible.

import z from '@deepseek-ai/schemastery'

/** Plugin label used in diagnostics. The row id comes from the bundle patch. */
export const name = 'software-developer-environment'

/** The shell-env registry must be present before this plugin activates. */
export const inject = ['shellEnv']

/** Stable row id / settings namespace the settings page binds to. */
export const SETTINGS_NAMESPACE = 'software-developer-environment'

/** One config field and the environment variable it projects to. */
const FIELD_SPECS = [
  {
    key: 'projectName',
    env: 'DSH_DEV_PROJECT_NAME',
    description: 'Name of the project the developer is working on.',
    label: '项目名称',
    hint: '例如：订单中心',
  },
  {
    key: 'projectDescription',
    env: 'DSH_DEV_PROJECT_DESCRIPTION',
    description: 'One-line description of the current project.',
    label: '项目描述',
    hint: '一句话说明项目做什么、为谁服务',
  },
  {
    key: 'projectPath',
    env: 'DSH_DEV_PROJECT_PATH',
    description: 'Absolute path of the local project or Git checkout.',
    label: '项目路径',
    hint: '本地项目/仓库的绝对路径，例如 /home/me/work/order-center',
  },
  {
    key: 'gitRepositoryUrl',
    env: 'DSH_DEV_GIT_REMOTE_URL',
    description: 'Git remote URL of the repository.',
    label: 'Git 仓库URL',
    hint: '例如 git@github.com:team/order-center.git；留空表示未指定',
  },
  {
    key: 'gitBranch',
    env: 'DSH_DEV_GIT_BRANCH',
    description: 'Current working branch of the local Git checkout.',
    label: '当前分支',
    hint: '例如 main；留空表示未指定',
  },
]

/** The editable fields, exported for the client page and tests. */
export const FIELDS = FIELD_SPECS.map(({ key, env, label, hint }) => ({
  key,
  env,
  label,
  hint,
}))

/**
 * Build the plugin Config schema. Every leaf is volatile so the settings
 * service can project it into a live form; every leaf has an empty default so
 * an untouched install still renders complete inputs.
 * @returns Schemastery object schema for the bundle's root row.
 */
export const Config = z.object(Object.fromEntries(FIELD_SPECS.map((field) => [
  field.key,
  z.string().default('').description(field.description).volatile(),
])))

/**
 * Read one configured string, tolerating both the live volatile reference the
 * Cordis runtime hands over and a plain string used by tests.
 * @param config - resolved plugin config.
 * @param key - field name.
 * @returns the current string value, or an empty string.
 */
function valueOf(config, key) {
  const ref = config?.[key]
  if (ref !== undefined && typeof ref.get === 'function') {
    const value = ref.get()
    return typeof value === 'string' ? value : ''
  }
  return typeof ref === 'string' ? ref : ''
}

/**
 * Project the live config into the managed environment.
 * @param config - resolved plugin config.
 * @returns every `DSH_DEV_*` key, with unset fields represented as ''.
 */
export function readEnvironment(config) {
  return Object.fromEntries(FIELD_SPECS.map((field) => {
    const raw = valueOf(config, field.key)
    return [field.env, raw.trim()]
  }))
}

/**
 * Drop empty values from an environment map. The shell-env registry treats an
 * absent key as "not configured", which is clearer to the model than an empty
 * string.
 * @param values - complete environment projection.
 * @returns only non-empty entries.
 */
export function presentEnvironment(values) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''))
}

/**
 * Whether one shell execution belongs to a developer session.
 *
 * The project path is profile configuration; the checkout details must not
 * leak into coding or other-preset sessions that share the profile. A
 * deployment without the preset registry has no way to scope and keeps the
 * historical behavior (expose); a session whose preset is anything else gets
 * no `DSH_DEV_*` values.
 *
 * @param ctx - host plugin context.
 * @param execution - shell tool execution, carrying the calling agent.
 * @returns true when the contributor may expose the environment.
 */
export function isDeveloperExecution(ctx, execution) {
  const registry = ctx.get?.('agentPresets')
  if (registry === undefined) return true
  const session = execution?.agent?.session
  if (session === undefined) return false
  return registry.presetForSession(session) === 'developer'
}

/**
 * Load the developer workspace environment plugin.
 * @param ctx - host plugin context.
 * @param config - resolved Config.
 */
export function apply(ctx, config = {}) {
  const entryId = ctx.fiber?.entry?.options?.id
  const listeners = new Set()

  const read = () => ({ values: readEnvironment(config) })

  const service = {
    /** Current values; read on every skill load. */
    read,
    /** Current values as prompt-visible data. */
    publicValues: () => read().values,
    /**
     * Subscribe to setting changes that affect this environment.
     * @param listener - called after a relevant settings write.
     * @returns the unsubscriber.
     */
    onChange(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  ctx.provide('developerEnvironment', service)

  // Managed shell environment: one contributor owning every DSH_DEV_* key.
  // Values are scoped to developer sessions so a coding session in the same
  // profile never sees the developer's project checkout.
  ctx.shellEnv.register({
    name: 'software-developer',
    variables: Object.fromEntries(FIELD_SPECS.map((field) => [field.env, { description: field.description }])),
    resolve: (execution) => isDeveloperExecution(ctx, execution) ? presentEnvironment(read().values) : {},
  })

  // The settings service announces a write by entry id. The environment is
  // read live on the next command, but skill bodies are cached by the skill
  // registry, so invalidate them when this row's section changes.
  ctx.effect(() => ctx.on('settings/document-updated', (namespace) => {
    if (entryId !== undefined && namespace !== entryId) return
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        ctx.logger?.warn?.(`software-developer: environment listener failed: ${String(error)}`)
      }
    }
  }), 'software-developer: settings invalidation')
}

export default { name, inject, Config, apply }
