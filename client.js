/**
 * Browser half of the MiniMax balance plugin.
 *
 * Renders one pill in the composer dock and one page in Settings. The pill
 * reads the Host's cached snapshot from a small local route, so the browser
 * never sees the API key and never talks to MiniMax directly. The Settings page
 * edits the provider, the query address, the interval, and the stored API key
 * through the Host's settings route.
 */
window.__ModuleLoader__.load({
  id: 'dsh-minimax-usage',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    /** The Host's cached snapshot; relative to the page base. */
    const USAGE_ROUTE = 'plugins/dsh-minimax-usage/usage'
    /** The Host's settings route; same origin, same admission rule. */
    const SETTINGS_ROUTE = 'plugins/dsh-minimax-usage/settings'
    /** Fallback refresh cadence while the Host reports no interval. */
    const DEFAULT_INTERVAL_MS = 60_000
    /** Quickest the pill re-reads the local snapshot. */
    const MIN_REFRESH_MS = 5_000
    /** Longest the pill waits before re-reading the local snapshot. */
    const MAX_REFRESH_MS = 60_000
    /** Retry delay while the Host reports its first poll as pending. */
    const PENDING_RETRY_MS = 2_000
    /** Cross-component signal that settings were just saved. */
    const SETTINGS_EVENT = 'minimax-usage:settings-changed'

    /** Provider presets the settings page can fill in; ids match the Host. */
    const PRESETS = [
      { id: 'minimax-cn', endpoint: 'https://api.minimaxi.com/v1/token_plan/remains' },
      { id: 'minimax-intl', endpoint: 'https://api.minimax.io/v1/token_plan/remains' },
    ]

    /** Visible copy, one dictionary per supported language. */
    const DICTIONARIES = {
      en: {
        nav: 'MiniMax balance',
        title: 'MiniMax balance',
        pending: 'Reading balance',
        noCredential: 'MiniMax key not set',
        failed: 'Balance unavailable',
        window: '5h',
        week: 'week',
        updated: 'Updated',
        settingsTitle: 'MiniMax balance',
        settingsIntro: 'Pick where the balance comes from and how often the Host asks for it. The key stays in the credential store; the browser never sees it.',
        providerLabel: 'Provider',
        presetCn: 'MiniMax China',
        presetIntl: 'MiniMax International',
        presetCustom: 'Custom',
        providerNameLabel: 'Provider name',
        endpointLabel: 'Query address',
        endpointHint: 'Leave it as the preset address to keep using that preset.',
        intervalLabel: 'Query interval (seconds)',
        intervalHint: '5 to 3600 seconds. Saving applies it immediately.',
        apiKeyLabel: 'API key',
        apiKeyPlaceholder: 'Enter a new key; leave blank to keep the current one',
        apiKeySet: 'A key is stored in the credential store.',
        apiKeyUnset: 'No key is stored yet.',
        save: 'Save',
        saving: 'Saving',
        saved: 'Saved',
        saveFailed: 'Save failed',
        clearKey: 'Remove key',
        keyCleared: 'Key removed',
        loadFailed: 'Could not read settings',
        retry: 'Retry',
        invalidInterval: 'Use an interval between 5 and 3600 seconds.',
        invalidEndpoint: 'The query address must start with http:// or https://.',
        credentialName: 'Stored as',
      },
      zh: {
        nav: 'MiniMax 余额',
        title: 'MiniMax 余额',
        pending: '正在读取余额',
        noCredential: '未配置 MiniMax 密钥',
        failed: '余额不可用',
        window: '5 小时',
        week: '本周',
        updated: '更新于',
        settingsTitle: 'MiniMax 余额',
        settingsIntro: '选择余额来源地址和主机的查询间隔。密钥保存在凭据库中，浏览器不会读取它。',
        providerLabel: '供应商',
        presetCn: 'MiniMax 中国站',
        presetIntl: 'MiniMax 国际站',
        presetCustom: '自定义',
        providerNameLabel: '供应商名称',
        endpointLabel: '查询地址',
        endpointHint: '保持为预设地址时继续使用该预设。',
        intervalLabel: '查询间隔（秒）',
        intervalHint: '5 到 3600 秒，保存后立即生效。',
        apiKeyLabel: 'API 密钥',
        apiKeyPlaceholder: '输入新密钥；留空表示不修改',
        apiKeySet: '凭据库中已保存密钥。',
        apiKeyUnset: '凭据库中尚未保存密钥。',
        save: '保存',
        saving: '保存中',
        saved: '已保存',
        saveFailed: '保存失败',
        clearKey: '清除密钥',
        keyCleared: '密钥已清除',
        loadFailed: '无法读取设置',
        retry: '重试',
        invalidInterval: '查询间隔需要在 5 到 3600 秒之间。',
        invalidEndpoint: '查询地址需要以 http:// 或 https:// 开头。',
        credentialName: '保存位置',
      },
    }

    /** Shared field layout: label above the control. */
    const FIELD_STYLE = {
      display: 'grid',
      gap: '4px',
      fontSize: '13px',
    }
    /** Text/number/password controls and the preset select. */
    const INPUT_STYLE = {
      width: '100%',
      boxSizing: 'border-box',
      padding: '5px 8px',
      borderRadius: 'var(--dsw-radius-sm, 6px)',
      border: '1px solid var(--dsw-alias-border-secondary, #d0d0d0)',
      background: 'var(--dsw-alias-background-primary, transparent)',
      color: 'inherit',
      font: 'inherit',
      fontSize: '13px',
    }
    /** Secondary copy under a control. */
    const HINT_STYLE = {
      margin: 0,
      fontSize: '12px',
      color: 'var(--dsw-alias-label-tertiary, inherit)',
    }
    /** Bordered button shared by Save and Remove key. */
    const BUTTON_STYLE = {
      padding: '4px 12px',
      borderRadius: 'var(--dsw-radius-sm, 6px)',
      border: '1px solid var(--dsw-alias-border-secondary, #d0d0d0)',
      background: 'var(--dsw-alias-background-primary, transparent)',
      color: 'inherit',
      font: 'inherit',
      fontSize: '13px',
      cursor: 'pointer',
    }

    /**
     * Pick the bucket the pill leads with: the general text bucket, else the
     * first one the account reports.
     * @param {Array<Record<string, unknown>>} models - normalized buckets.
     * @returns {Record<string, unknown> | undefined} the bucket to show.
     */
    function leadModel(models) {
      if (!Array.isArray(models) || models.length === 0) return undefined
      return models.find(entry => entry.model === 'general') ?? models[0]
    }

    /**
     * @param {number | null} value - a percentage.
     * @returns {string} the rounded percentage, or an em dash.
     */
    function percent(value) {
      return typeof value === 'number' ? `${Math.round(value)}%` : '—'
    }

    /**
     * @param {number | null} ms - milliseconds until a reset.
     * @returns {string} a compact duration such as `4h37m`.
     */
    function duration(ms) {
      if (typeof ms !== 'number' || ms <= 0) return ''
      const totalMinutes = Math.floor(ms / 60_000)
      const hours = Math.floor(totalMinutes / 60)
      const minutes = totalMinutes % 60
      return hours > 0 ? `${hours}h${minutes}m` : `${minutes}m`
    }

    /**
     * @param {unknown} error - a caught failure.
     * @returns {string} a display message.
     */
    function textOf(error) {
      return error && typeof error.message === 'string' ? error.message : String(error)
    }

    /**
     * The composer-dock pill.
     * @param {{ t?: (key: string) => string }} props - renderer-provided props.
     * @returns {React.ReactElement} the pill.
     */
    function MiniMaxBalancePill(props) {
      const translate = typeof props.t === 'function' ? props.t : (key => DICTIONARIES.en[key] ?? key)
      const [snapshot, setSnapshot] = useState(null)

      useEffect(() => {
        let alive = true
        let timer
        const load = async () => {
          let next
          try {
            const response = await fetch(USAGE_ROUTE, { credentials: 'same-origin' })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            next = await response.json()
            if (alive) setSnapshot(next)
          } catch (error) {
            if (!alive) return
            next = {
              state: 'error',
              error: textOf(error),
              models: [],
            }
            setSnapshot(next)
          }
          if (!alive) return
          // A settings save restarts the Host poller on this build, so a
          // `pending` snapshot is a few hundred milliseconds old; retry it
          // quickly instead of waiting a full interval.
          if (next?.state === 'pending') {
            timer = setTimeout(() => { void load() }, PENDING_RETRY_MS)
            return
          }
          const interval = Number(next?.intervalMs)
          const delay = Number.isFinite(interval)
            ? Math.min(MAX_REFRESH_MS, Math.max(MIN_REFRESH_MS, Math.round(interval)))
            : DEFAULT_INTERVAL_MS
          timer = setTimeout(() => { void load() }, delay)
        }
        const reload = () => {
          clearTimeout(timer)
          void load()
        }
        void load()
        window.addEventListener(SETTINGS_EVENT, reload)
        return () => {
          alive = false
          clearTimeout(timer)
          window.removeEventListener(SETTINGS_EVENT, reload)
        }
      }, [])

      const state = snapshot?.state ?? 'pending'
      const models = snapshot?.models ?? []
      const lead = leadModel(models)

      let color = 'var(--dsw-alias-label-tertiary)'
      let text
      let title = translate('title')

      if (state === 'pending') {
        text = translate('pending')
      } else if (state === 'no-credential') {
        color = 'var(--dsw-alias-state-warn-primary)'
        text = translate('noCredential')
      } else if (state === 'error') {
        color = 'var(--dsw-alias-state-error-primary)'
        text = translate('failed')
        title = `${translate('failed')}: ${snapshot?.error ?? ''}`
      } else if (lead) {
        const window = percent(lead.intervalRemainingPercent)
        const week = percent(lead.weeklyRemainingPercent)
        const remaining = lead.intervalRemainingPercent
        color = remaining === null
          ? 'var(--dsw-alias-label-tertiary)'
          : remaining <= 20
            ? 'var(--dsw-alias-state-error-primary)'
            : remaining <= 50
              ? 'var(--dsw-alias-state-warn-primary)'
              : 'var(--dsw-alias-state-success-primary)'
        text = `${translate('window')} ${window} · ${translate('week')} ${week}`
        const reset = duration(lead.intervalRemainsMs)
        const updated = snapshot?.updatedAt ? new Date(snapshot.updatedAt).toLocaleTimeString() : ''
        title = `${translate('title')} — ${text}${reset ? ` (${reset})` : ''}${updated ? ` · ${translate('updated')} ${updated}` : ''}`
      } else {
        text = translate('failed')
      }

      return h('span', {
        'data-minimax-balance': true,
        title,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          maxWidth: '100%',
          padding: '1px 8px',
          borderRadius: 'var(--dsw-radius-sm, 6px)',
          background: 'transparent',
          color,
          font: 'inherit',
          fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)',
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        },
      }, h('span', {
        'aria-hidden': true,
        style: {
          width: '6px',
          height: '6px',
          flex: 'none',
          borderRadius: '50%',
          background: 'currentColor',
        },
      }), h('span', {
        style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
      }, text))
    }

    /**
     * Project one settings payload onto the editable form.
     * @param {Record<string, unknown>} settings - the Host's settings view.
     * @returns {Record<string, string>} form values.
     */
    function toForm(settings) {
      const provider = typeof settings.provider === 'string' ? settings.provider : 'minimax-cn'
      const preset = PRESETS.find(candidate => candidate.id === provider)
      const interval = Number(settings.intervalMs)
      return {
        choice: preset === undefined ? 'custom' : preset.id,
        name: preset === undefined ? provider : '',
        endpoint: typeof settings.endpoint === 'string' ? settings.endpoint : '',
        intervalSec: String(Number.isFinite(interval) ? Math.round(interval / 1000) : 60),
        apiKey: '',
      }
    }

    /**
     * One settings page row: a label, a control, and optional hint copy.
     * @param {{ label: string, hint?: string, control: React.ReactNode }} props - row content.
     * @returns {React.ReactElement} the row.
     */
    function Field(props) {
      return h('label', { style: FIELD_STYLE }, h('span', null, props.label), props.control,
        props.hint === undefined ? null : h('small', { style: HINT_STYLE }, props.hint))
    }

    /**
     * The Settings page: provider preset, query address, interval, and key.
     * @param {{ t?: (key: string) => string }} props - renderer-provided props.
     * @returns {React.ReactElement} the page.
     */
    function MiniMaxSettings(props) {
      const translate = typeof props.t === 'function' ? props.t : (key => DICTIONARIES.en[key] ?? key)
      const [settings, setSettings] = useState(null)
      const [form, setForm] = useState(null)
      const [status, setStatus] = useState('loading')
      const [error, setError] = useState(null)
      const [saving, setSaving] = useState(false)
      const [notice, setNotice] = useState(null)

      const load = async () => {
        setStatus('loading')
        setError(null)
        try {
          const response = await fetch(SETTINGS_ROUTE, { credentials: 'same-origin' })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(payload?.error ?? `HTTP ${response.status}`)
          setSettings(payload)
          setForm(toForm(payload))
          setStatus('ready')
        } catch (failure) {
          setError(textOf(failure))
          setStatus('error')
        }
      }

      useEffect(() => { void load() }, [])

      /**
       * @param {Partial<Record<string, string>>} patch - form fields to replace.
       */
      const update = (patch) => { setForm(current => (current === null ? current : { ...current, ...patch })) }

      /**
       * Choose a provider preset and fill its address.
       * @param {string} choice - preset id or `custom`.
       */
      const choose = (choice) => {
        const preset = PRESETS.find(candidate => candidate.id === choice)
        setForm(current => (current === null
          ? current
          : { ...current, choice, name: choice === 'custom' ? current.name || 'custom' : '', endpoint: preset ? preset.endpoint : current.endpoint }))
      }

      /**
       * Submit the current form; the Host validates and persists every field.
       * @returns {Promise<void>} settles after the write.
       */
      const save = async () => {
        if (form === null) return
        const seconds = Number(form.intervalSec)
        if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600) {
          setNotice({ kind: 'error', text: translate('invalidInterval') })
          return
        }
        const endpoint = form.endpoint.trim()
        if (endpoint !== '' && !/^https?:\/\//i.test(endpoint)) {
          setNotice({ kind: 'error', text: translate('invalidEndpoint') })
          return
        }
        const preset = PRESETS.find(candidate => candidate.id === form.choice)
        const provider = form.choice === 'custom' ? (form.name.trim() || 'custom') : form.choice
        const body = {
          provider,
          endpoint: preset !== undefined && preset.endpoint === endpoint ? '' : endpoint,
          intervalMs: Math.round(seconds) * 1000,
        }
        if (form.apiKey.trim() !== '') body.apiKey = form.apiKey.trim()
        setSaving(true)
        setNotice(null)
        try {
          const response = await fetch(SETTINGS_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok || payload?.ok !== true) throw new Error(payload?.error ?? `HTTP ${response.status}`)
          setSettings(payload.settings)
          setForm(toForm(payload.settings))
          setNotice({ kind: 'ok', text: translate('saved') })
          window.dispatchEvent(new CustomEvent(SETTINGS_EVENT))
        } catch (failure) {
          setNotice({ kind: 'error', text: `${translate('saveFailed')}: ${textOf(failure)}` })
        } finally {
          setSaving(false)
        }
      }

      /**
       * Remove the stored key without touching the other settings.
       * @returns {Promise<void>} settles after the write.
       */
      const clearKey = async () => {
        setSaving(true)
        setNotice(null)
        try {
          const response = await fetch(SETTINGS_ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ clearApiKey: true }),
          })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok || payload?.ok !== true) throw new Error(payload?.error ?? `HTTP ${response.status}`)
          setSettings(payload.settings)
          setForm(toForm(payload.settings))
          setNotice({ kind: 'ok', text: translate('keyCleared') })
          window.dispatchEvent(new CustomEvent(SETTINGS_EVENT))
        } catch (failure) {
          setNotice({ kind: 'error', text: `${translate('saveFailed')}: ${textOf(failure)}` })
        } finally {
          setSaving(false)
        }
      }

      if (status === 'loading') {
        return h('div', { 'data-minimax-settings': true, style: { fontSize: '13px' } }, translate('pending'))
      }
      if (status === 'error') {
        return h('div', {
          'data-minimax-settings': true,
          role: 'alert',
          style: { display: 'grid', gap: '8px', fontSize: '13px', color: 'var(--dsw-alias-state-error-primary)' },
        }, h('span', null, `${translate('loadFailed')}: ${error ?? ''}`),
        h('button', { type: 'button', style: BUTTON_STYLE, onClick: () => { void load() } }, translate('retry')))
      }

      const configured = settings?.apiKeyConfigured === true
      const masked = typeof settings?.apiKeyMasked === 'string' ? settings.apiKeyMasked : null
      const preset = PRESETS.find(candidate => candidate.id === form.choice)

      return h('div', { 'data-minimax-settings': true, style: { display: 'grid', gap: '16px', maxWidth: '560px' } },
        h('div', { style: { display: 'grid', gap: '4px' } },
          h('h3', { style: { margin: 0, fontSize: '15px', fontWeight: 600 } }, translate('settingsTitle')),
          h('p', { style: HINT_STYLE }, translate('settingsIntro'))),
        h(Field, {
          label: translate('providerLabel'),
          control: h('select', {
            style: INPUT_STYLE,
            value: form.choice,
            onChange: event => { choose(event.target.value) },
          },
          h('option', { value: 'minimax-cn' }, translate('presetCn')),
          h('option', { value: 'minimax-intl' }, translate('presetIntl')),
          h('option', { value: 'custom' }, translate('presetCustom'))),
        }),
        form.choice === 'custom' ? h(Field, {
          label: translate('providerNameLabel'),
          control: h('input', {
            type: 'text',
            style: INPUT_STYLE,
            value: form.name,
            placeholder: 'custom',
            onChange: event => { update({ name: event.target.value }) },
          }),
        }) : null,
        h(Field, {
          label: translate('endpointLabel'),
          hint: translate('endpointHint'),
          control: h('input', {
            type: 'url',
            style: INPUT_STYLE,
            value: form.endpoint,
            placeholder: preset ? preset.endpoint : 'https://',
            onChange: event => { update({ endpoint: event.target.value }) },
          }),
        }),
        h(Field, {
          label: translate('intervalLabel'),
          hint: translate('intervalHint'),
          control: h('input', {
            type: 'number',
            min: '5',
            max: '3600',
            step: '1',
            style: INPUT_STYLE,
            value: form.intervalSec,
            onChange: event => { update({ intervalSec: event.target.value }) },
          }),
        }),
        h(Field, {
          label: translate('apiKeyLabel'),
          hint: configured ? translate('apiKeySet') : translate('apiKeyUnset'),
          control: h('input', {
            type: 'password',
            autoComplete: 'off',
            style: INPUT_STYLE,
            value: form.apiKey,
            placeholder: configured && masked !== null ? masked : translate('apiKeyPlaceholder'),
            onChange: event => { update({ apiKey: event.target.value }) },
          }),
        }),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
          h('button', { type: 'button', style: BUTTON_STYLE, disabled: saving, onClick: () => { void save() } },
            translate(saving ? 'saving' : 'save')),
          h('button', {
            type: 'button',
            style: BUTTON_STYLE,
            disabled: saving || !configured,
            onClick: () => { void clearKey() },
          }, translate('clearKey')),
          h('span', {
            role: 'status',
            'aria-live': 'polite',
            style: {
              fontSize: '12px',
              color: notice?.kind === 'error'
                ? 'var(--dsw-alias-state-error-primary)'
                : 'var(--dsw-alias-state-success-primary)',
            },
          }, notice?.text ?? '')),
        h('p', { style: HINT_STYLE }, `${translate('credentialName')}: ${settings?.apiKeyEnv ?? 'MINIMAX_CN_API_KEY'}`))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register('minimaxUsage', DICTIONARIES),
          'dsh-minimax-usage: dictionaries',
        )
        const t = ctx.locale.bind('minimaxUsage')
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'minimax-balance',
          order: 2,
          locale: 'minimaxUsage',
        }, MiniMaxBalancePill))
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'minimax-usage',
          order: 40,
          label: () => t('nav'),
          locale: 'minimaxUsage',
        }, MiniMaxSettings))
      },
    }
  },
})
