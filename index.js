/**
 * Host half of the MiniMax balance plugin.
 *
 * The API key never leaves the Host. This side polls the configured endpoint
 * on a configurable interval, keeps the newest snapshot in memory, and serves
 * that snapshot to the browser through one small JSON route. A second route
 * lets the Settings page change the provider, the query address, the interval,
 * and the stored API key without editing the profile patch by hand.
 */

/** Services this plugin needs: the credential store, the web server, the
 *  connection service that decides whether a peer may call the routes, and the
 *  timer service. */
export const inject = ['connection', 'webServer', 'credentials', 'timer']

/** Host paths of the JSON routes the browser reads and writes. */
export const USAGE_ROUTE = '/plugins/dsh-minimax-usage/usage'
export const SETTINGS_ROUTE = '/plugins/dsh-minimax-usage/settings'

/** Defaults for the row's configuration; the patch and the Settings page
 *  override them. */
const DEFAULTS = {
  provider: 'minimax-cn',
  endpoint: '',
  apiKeyEnv: 'MINIMAX_CN_API_KEY',
  intervalMs: 60_000,
  timeoutMs: 15_000,
}

/** Query addresses a known provider name falls back to when no address is set. */
const PROVIDER_PRESETS = {
  'minimax-cn': 'https://api.minimaxi.com/v1/token_plan/remains',
  'minimax-intl': 'https://api.minimax.io/v1/token_plan/remains',
}

/** Shortest and longest poll interval the Host accepts. */
const MIN_INTERVAL_MS = 5_000
const MAX_INTERVAL_MS = 3_600_000
/** Largest settings write the Host reads. */
const MAX_BODY_BYTES = 64 * 1024
/** Credential references are POSIX shell identifiers. */
const REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Schemastery is an optional Host dependency rather than this bundle's own, so
 * the import may fail where the profile does not carry it (the desktop profile
 * does not). Without a schema the row keeps its plain configuration and saving
 * settings restarts this plugin instead of updating it in place; the restart
 * costs one poll, and the settings response is built from the values just
 * written, so it stays correct either way.
 */
let schemastery
try {
  schemastery = (await import('@deepseek-ai/schemastery')).default
} catch {
  schemastery = undefined
}

/**
 * Mark one field live so the Host exposes it to settings forms and hands
 * `apply` a reference that follows edits without a restart.
 * @param {unknown} schema - a schemastery field.
 * @returns {unknown} the same field, marked volatile when the schema supports it.
 */
function live(schema) {
  return typeof schema?.volatile === 'function' ? schema.volatile() : schema
}

/** Configuration schema; every user-editable field is live. */
export const Config = schemastery === undefined ? undefined : schemastery.object({
  provider: live(schemastery.string().default(DEFAULTS.provider)),
  endpoint: live(schemastery.string().default(DEFAULTS.endpoint)),
  apiKeyEnv: live(schemastery.string().default(DEFAULTS.apiKeyEnv)),
  intervalMs: live(schemastery.number().min(MIN_INTERVAL_MS).max(MAX_INTERVAL_MS).default(DEFAULTS.intervalMs)),
  timeoutMs: live(schemastery.number().min(1_000).max(120_000).default(DEFAULTS.timeoutMs)),
})

/**
 * Reduce MiniMax's `model_remains` payload to the fields the pill renders.
 * @param {unknown} body - the parsed upstream response.
 * @returns {Array<Record<string, unknown>>} one entry per model bucket.
 */
export function normalizeModels(body) {
  const entries = Array.isArray(body?.model_remains) ? body.model_remains : []
  return entries.map(entry => ({
    model: typeof entry?.model_name === 'string' ? entry.model_name : 'general',
    intervalRemainingPercent: numberOrNull(entry?.current_interval_remaining_percent),
    weeklyRemainingPercent: numberOrNull(entry?.current_weekly_remaining_percent),
    intervalEndTime: numberOrNull(entry?.end_time),
    weeklyEndTime: numberOrNull(entry?.weekly_end_time),
    intervalRemainsMs: numberOrNull(entry?.remains_time),
    weeklyRemainsMs: numberOrNull(entry?.weekly_remains_time),
    boostPermille: numberOrNull(entry?.weekly_boost_permille),
  }))
}

/**
 * @param {unknown} value - candidate number.
 * @returns {number | null} the number, or null when it is not a finite number.
 */
function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * @param {unknown} error - a caught failure.
 * @returns {string} the message a settings client can display.
 */
function message(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Host plugin entry.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin context.
 * @param {Record<string, unknown>} [config] - the row's configuration; live
 *   fields arrive as references whose `get()` returns the current value.
 */
export function apply(ctx, config) {
  /**
   * Read one field through its live reference when the Host supplies one.
   * @param {string} key - field name.
   * @returns {unknown} the current value.
   */
  const read = (key) => {
    const value = config?.[key]
    return value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value
  }
  /**
   * Read one configured text field, falling back when it is blank.
   * @param {string} key - field name.
   * @param {string} fallback - value used when the field is blank.
   * @returns {string} the trimmed value or the fallback.
   */
  const text = (key, fallback) => {
    const value = read(key)
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
  }
  /**
   * Resolve an address from its provider name and configured address.
   * @param {string} providerName - provider name in effect.
   * @param {unknown} address - configured address, possibly blank.
   * @returns {string} the address to poll.
   */
  const resolveEndpoint = (providerName, address) => {
    const configured = typeof address === 'string' ? address.trim() : ''
    return configured || PROVIDER_PRESETS[providerName] || PROVIDER_PRESETS[DEFAULTS.provider]
  }
  /** @returns {string} the provider name currently in effect. */
  const provider = () => text('provider', DEFAULTS.provider).slice(0, 64)
  /** @returns {string} the address the Host polls. */
  const endpoint = () => resolveEndpoint(provider(), text('endpoint', ''))
  /** @returns {string} the credential reference the API key is stored under. */
  const apiKeyEnv = () => text('apiKeyEnv', DEFAULTS.apiKeyEnv)
  /** @returns {number} the poll interval, kept inside the accepted range. */
  const intervalMs = () => {
    const value = Number(read('intervalMs'))
    return Number.isFinite(value)
      ? Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.round(value)))
      : DEFAULTS.intervalMs
  }
  /** @returns {number} the upstream timeout, kept inside the accepted range. */
  const timeoutMs = () => {
    const value = Number(read('timeoutMs'))
    return Number.isFinite(value) ? Math.min(120_000, Math.max(1_000, Math.round(value))) : DEFAULTS.timeoutMs
  }

  /** The snapshot the browser reads; replaced wholesale on every poll. */
  let snapshot = composeSnapshot('pending')
  /** Keeps a slow request from overlapping the next tick. */
  let polling = false

  /**
   * @param {string} state - snapshot state.
   * @param {Record<string, unknown>} [extra] - fields beyond the poll target.
   * @returns {Record<string, unknown>} a snapshot naming the current target.
   */
  function composeSnapshot(state, extra) {
    return {
      state,
      updatedAt: Date.now(),
      provider: provider(),
      endpoint: endpoint(),
      intervalMs: intervalMs(),
      models: [],
      ...extra,
    }
  }

  /**
   * Ask the credential store about the configured reference, never its value.
   * @param {string} ref - candidate reference.
   * @returns {Promise<Record<string, unknown> | undefined>} presence facts.
   */
  async function describeCredential(ref) {
    if (!REF_PATTERN.test(ref)) return undefined
    try {
      return await ctx.credentials.describe(ref)
    } catch {
      return undefined
    }
  }

  /**
   * Poll the configured endpoint once and replace the cached snapshot.
   * @returns {Promise<void>} settles when the snapshot has been replaced.
   */
  async function refresh() {
    if (polling) return
    polling = true
    try {
      const resolved = await ctx.credentials.resolve(apiKeyEnv())
      const key = resolved?.value
      if (!key) {
        snapshot = composeSnapshot('no-credential')
        return
      }
      const response = await fetch(endpoint(), {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(timeoutMs()),
      })
      const body = await response.json().catch(() => undefined)
      const status = body?.base_resp?.status_code
      if (!response.ok || (status !== undefined && status !== 0)) {
        snapshot = composeSnapshot('error', {
          error: body?.base_resp?.status_msg ?? `HTTP ${response.status}`,
          models: snapshot.models,
        })
        return
      }
      snapshot = composeSnapshot('ok', { models: normalizeModels(body) })
    } catch (error) {
      snapshot = composeSnapshot('error', { error: message(error), models: snapshot.models })
    } finally {
      polling = false
    }
  }

  /**
   * The Settings page reads this: what is configured now, and which presets a
   * provider choice can fill in.
   * @returns {Promise<Record<string, unknown>>} a value-free settings view.
   */
  async function settingsView() {
    const ref = apiKeyEnv()
    const credential = await describeCredential(ref)
    return {
      provider: provider(),
      endpoint: endpoint(),
      endpointSource: text('endpoint', '') === '' ? 'preset' : 'custom',
      intervalMs: intervalMs(),
      timeoutMs: timeoutMs(),
      apiKeyEnv: ref,
      apiKeyConfigured: credential?.configured === true,
      apiKeySource: typeof credential?.source === 'string' ? credential.source : null,
      apiKeyMasked: typeof credential?.masked === 'string' ? credential.masked : null,
      presets: Object.entries(PROVIDER_PRESETS).map(([id, url]) => ({ id, endpoint: url })),
    }
  }

  /**
   * Validate one settings write and apply it to the configuration and the
   * credential store. A live configuration change reaches the running poller
   * without a restart; a Host without live fields restarts this plugin.
   * @param {Record<string, unknown>} input - the parsed request body.
   * @returns {Promise<Record<string, unknown>>} the configuration fields written.
   */
  async function applySettings(input) {
    /** @type {Record<string, unknown>} */
    const patch = {}
    if (input.provider !== undefined) {
      if (typeof input.provider !== 'string') throw new Error('provider must be a string')
      const value = input.provider.trim()
      if (value === '' || value.length > 64) throw new Error('provider must be 1-64 characters')
      patch.provider = value
    }
    if (input.endpoint !== undefined) {
      if (typeof input.endpoint !== 'string') throw new Error('endpoint must be a string')
      const value = input.endpoint.trim()
      if (value.length > 2048) throw new Error('endpoint is too long')
      if (value !== '' && !/^https?:\/\//i.test(value)) throw new Error('endpoint must start with http:// or https://')
      patch.endpoint = value
    }
    if (input.intervalMs !== undefined) {
      const value = Number(input.intervalMs)
      if (!Number.isFinite(value) || value < MIN_INTERVAL_MS || value > MAX_INTERVAL_MS) {
        throw new Error(`intervalMs must be between ${MIN_INTERVAL_MS} and ${MAX_INTERVAL_MS}`)
      }
      patch.intervalMs = Math.round(value)
    }
    const key = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
    if (key !== '') {
      await ctx.credentials.set(apiKeyEnv(), key)
    } else if (input.clearApiKey === true) {
      await ctx.credentials.unset(apiKeyEnv())
    }
    if (Object.keys(patch).length > 0) {
      const entry = ctx.fiber.entry
      const editor = ctx.get('configEditor')
      if (entry === undefined || editor === undefined) throw new Error('This profile cannot save plugin configuration')
      await editor.edit(entry, current => ({ ...current, ...patch }))
    }
    return patch
  }

  /**
   * @param {import('node:http').IncomingMessage} req - the request.
   * @returns {number | undefined} the refusal status, or undefined when allowed.
   */
  function admit(req) {
    // The connection service decides whether this peer may call the route.
    try {
      return ctx.connection.requestRejection(req)
    } catch {
      return 503
    }
  }

  /**
   * @param {import('node:http').ServerResponse} res - the response.
   * @param {number} status - HTTP status.
   * @param {unknown} payload - JSON body.
   */
  function send(res, status, payload) {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    })
    res.end(JSON.stringify(payload))
  }

  /**
   * @param {import('node:http').IncomingMessage} req - the request.
   * @returns {Promise<Record<string, unknown>>} the parsed JSON object.
   */
  function readJson(req) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > MAX_BODY_BYTES) {
          reject(new Error('request body is too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('error', reject)
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        if (text === '') return resolve({})
        try {
          const parsed = JSON.parse(text)
          if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('request body must be a JSON object')
          }
          resolve(parsed)
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      })
    })
  }

  // One poll at a time, re-reading the interval every cycle so a settings
  // change takes effect on the next tick without restarting the plugin.
  ctx.effect(() => {
    let stopped = false
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer
    const schedule = () => {
      if (stopped) return
      timer = setTimeout(() => { void tick() }, intervalMs())
      timer.unref?.()
    }
    const tick = async () => {
      if (stopped) return
      await refresh()
      schedule()
    }
    void refresh().then(schedule, schedule)
    return () => {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, 'dsh-minimax-usage: balance poller')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: USAGE_ROUTE,
    handler: (req, res) => {
      const rejection = admit(req)
      if (rejection !== undefined) {
        send(res, rejection, { error: rejection === 401 ? 'unauthorized' : 'forbidden' })
        return
      }
      send(res, 200, snapshot)
    },
  }), 'dsh-minimax-usage: usage route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: SETTINGS_ROUTE,
    handler: (req, res) => { void handleSettings(req, res) },
  }), 'dsh-minimax-usage: settings route')

  /**
   * Read or write the plugin's settings over the local route.
   * @param {import('node:http').IncomingMessage} req - the request.
   * @param {import('node:http').ServerResponse} res - the response.
   * @returns {Promise<void>} settles after the response is written.
   */
  async function handleSettings(req, res) {
    const rejection = admit(req)
    if (rejection !== undefined) {
      send(res, rejection, { error: rejection === 401 ? 'unauthorized' : 'forbidden' })
      return
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      try {
        send(res, 200, await settingsView())
      } catch (error) {
        send(res, 500, { error: message(error) })
      }
      return
    }
    if (req.method !== 'POST') {
      send(res, 405, { error: 'method not allowed' })
      return
    }
    let patch
    try {
      patch = await applySettings(await readJson(req))
    } catch (error) {
      send(res, 400, { ok: false, error: message(error) })
      return
    }
    let settings
    try {
      settings = await settingsView()
    } catch {
      // A Host that restarted this plugin for an ordinary field change may have
      // disposed this fiber; the values just written are still the answer.
      settings = {}
    }
    // The just-written values are authoritative for this response: a live
    // configuration ref commits a moment after the write resolves, so reading
    // the refs here would report the previous values back to the page.
    const nextProvider = patch.provider ?? settings.provider ?? provider()
    const rawEndpoint = patch.endpoint ?? (settings.endpointSource === 'custom' ? settings.endpoint : '') ?? ''
    settings = {
      ...settings,
      provider: nextProvider,
      endpoint: resolveEndpoint(nextProvider, rawEndpoint),
      endpointSource: typeof rawEndpoint === 'string' && rawEndpoint.trim() === '' ? 'preset' : 'custom',
      intervalMs: patch.intervalMs ?? settings.intervalMs ?? intervalMs(),
    }
    void refresh()
    send(res, 200, { ok: true, settings })
  }
}
