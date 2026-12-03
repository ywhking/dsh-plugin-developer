/**
 * dsh-software-developer browser half.
 *
 * This file is a hand-authored client bundle in the Harness module-table
 * format (`window.__ModuleLoader__.load({ id, factory })`). The package has no
 * build step, so the wrapper and the plain `React.createElement` page below are
 * the shipped artifact. `require` resolves the browser platform modules the
 * shell already provides; the factory only registers a `settings.section`
 * contribution and never imports Host code.
 *
 * The page edits the settings namespace owned by the root row
 * `software-developer-environment` (lib/environment.js). It shows up in
 * Settings → 软件开发工程师 only while the Host serves that namespace, so a
 * profile without the row (or a non-web surface) shows no trace of it.
 */

window.__ModuleLoader__.load({
  id: 'dsh-software-developer',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const {
      SettingsForm,
      SettingsFormModel,
      SettingsValueField,
      settingsTextField,
    } = require('@deepseek-ai/dsh-client-ui-primitives')

    /** Settings nav id; also the `settings.section` slot key. */
    const SECTION_ID = 'software-developer'
    /** Loader entry id of the Host row, which is the settings namespace. */
    const SETTINGS_NS = 'software-developer-environment'
    /** Nav position: after General (0), Models (10), Plugins (15), IM (20), PM (25), Architect (26). */
    const SECTION_ORDER = 27

    /** Text fields the page edits, in display order. */
    const TEXT_FIELDS = [
      ['projectName', '项目名称', '例如：订单中心'],
      ['projectDescription', '项目描述', '一句话说明项目做什么、为谁服务'],
      ['projectPath', '项目路径', '本地项目/仓库的绝对路径，例如 /home/me/work/order-center'],
      ['gitRepositoryUrl', 'Git 仓库URL', '例如 git@github.com:team/order-center.git；留空表示未指定'],
      ['gitBranch', '当前分支', '例如 main；留空表示未指定'],
    ]

    /** Copy the settings form frame renders around this page's fields. */
    const FORM_LABELS = {
      unavailable: '当前部署没有启用软件开发工程师工作环境配置。',
      readOnly: '设置文档为只读，无法保存。',
      saveFailed: '保存失败，请检查后重试。',
      save: '保存',
      saving: '保存中…',
    }

    /** Page intro; `${...}` is intentionally a literal example for the user. */
    const INTRO = '这里配置当前项目的名称、描述、路径、Git 仓库 URL 与分支。'
      + '保存后，开发者会话的 shell 会获得 DSH_DEV_* 环境变量，项目上下文技能会使用这些值。'

    /** Props shared by every text field control. */
    function textFieldProps(state, props, key, label, hint) {
      const field = state.fields[key]
      const disabled = !state.writable || state.saving
      return {
        id: `developer-config-${key}`,
        label,
        hint,
        overriddenLabel: '已覆盖',
        resetLabel: '重置',
        invalidLabel: '格式无效',
        disabled,
        text: field.text,
        overridden: field.overridden,
        invalid: field.invalid,
        onEdit: (text) => { props.edit(key, text) },
        onReset: () => { props.resetField(key) },
      }
    }

    /** Render the page. */
    function SoftwareDeveloperSection(props) {
      const state = props.useDeveloperEnvironment((snapshot) => snapshot)
      const textFields = TEXT_FIELDS.map(([key, label, hint]) => React.createElement(
        SettingsValueField,
        { key, ...textFieldProps(state, props, key, label, hint) },
      ))
      return React.createElement(
        'div',
        null,
        React.createElement('p', {
          style: {
            margin: '0 0 16px',
            color: 'var(--dsw-text-secondary, #666)',
            lineHeight: 1.6,
          },
        }, INTRO),
        React.createElement(
          SettingsForm,
          {
            labels: FORM_LABELS,
            state,
            onSave: props.save,
            onDiscard: props.discard,
          },
          ...textFields,
        ),
      )
    }

    /** Required client services: the settings slot registry and shared forms. */
    const inject = ['slots', 'configForms']

    /**
     * Mount the settings section while the Host serves its namespace.
     * @param ctx - browser plugin context.
     */
    function apply(ctx) {
      const form = ctx.configForms.get(SETTINGS_NS)
      const model = new SettingsFormModel(
        form,
        TEXT_FIELDS.map(([key]) => settingsTextField(key)),
      )
      const formStore = model.bind(() => {
        const shell = model.shell()
        const fields = {}
        for (const [key] of TEXT_FIELDS) fields[key] = model.field(key)
        return { ...shell, fields }
      })

      const face = {
        hooks: {
          developerEnvironment: formStore,
        },
        edit: (field, text) => { model.actions().edit(field, text) },
        resetField: (field) => { model.actions().resetField(field) },
        save: () => { model.actions().save() },
        discard: () => { model.actions().discard() },
      }

      ctx.effect(() => () => {
        model.dispose()
      }, 'software-developer: settings form teardown')

      ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NS], () => ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: SECTION_ID,
        order: SECTION_ORDER,
        label: '软件开发工程师',
        inject: () => face,
      }, SoftwareDeveloperSection))), 'software-developer: settings section')
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
