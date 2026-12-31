import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-settings'
// Bundled from @deepseek-ai/schemastery 3.21.1-alpha.1, src/index.ts.
import z from '@deepseek-ai/schemastery'
import { defineZodLikeSchema, disableAutoSettingsForm } from '@miorin/dsh-plugin-knobs-ui/host'
import type { ZodType } from 'zod'
import { TURN_FILES_PROJECTION_KEY, type FileActivity, type TurnFilesMap } from '../lib/turn-files.js'
import { applyTurnFilesEvent, initTurnFiles, type PendingToolCall, type TurnFilesState } from '../lib/host-turn-files.js'
import { DEFAULT_VIEW, SECTION_VIEWS } from '../lib/default-view.js'

export const Config = z.object({
  defaultView: z.union(SECTION_VIEWS.map(view => z.const(view))).default(DEFAULT_VIEW).volatile(),
})

const FILE_ACTIVITIES: ReadonlySet<string> = new Set<FileActivity>(['read', 'write', 'both'])
const PENDING_ACTIONS: ReadonlySet<string> = new Set<PendingToolCall['action']>(['read', 'write'])
const PENDING_TOOLS: ReadonlySet<string> = new Set<PendingToolCall['tool']>([
  'read', 'read_image', 'write', 'edit', 'apply_patch', 'str_replace_editor',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isFileActivity(value: unknown): value is FileActivity {
  return typeof value === 'string' && FILE_ACTIVITIES.has(value)
}

function isPendingAction(value: unknown): value is PendingToolCall['action'] {
  return typeof value === 'string' && PENDING_ACTIONS.has(value)
}

function isPendingTool(value: unknown): value is PendingToolCall['tool'] {
  return typeof value === 'string' && PENDING_TOOLS.has(value)
}

function parseTurnFilesMap(value: unknown): TurnFilesMap {
  if (!isPlainObject(value)) {
    throw new TypeError('Expected turnFiles map to be a plain object')
  }
  return Object.fromEntries(
    Object.entries(value).map(([filePath, activity]) => {
      if (!isFileActivity(activity)) {
        throw new TypeError(`Invalid file activity for "${filePath}"`)
      }
      return [filePath, activity] as const
    }),
  )
}

function parsePendingToolCall(value: unknown): PendingToolCall {
  if (!isPlainObject(value)) {
    throw new TypeError('Expected pending tool call to be a plain object')
  }
  if (!isPendingAction(value.action)) {
    throw new TypeError('Invalid pending tool call action')
  }
  if (!Array.isArray(value.paths)) {
    throw new TypeError('Expected pending tool call paths to be an array of strings')
  }
  const paths = Array.from(value.paths, (path: unknown) => {
    if (typeof path !== 'string') {
      throw new TypeError('Expected pending tool call paths to contain only strings')
    }
    return path
  })
  if (!isPendingTool(value.tool)) {
    throw new TypeError('Invalid pending tool call tool')
  }
  return { action: value.action, paths, tool: value.tool }
}

function parseTurnFilesState(value: unknown): TurnFilesState {
  if (!isPlainObject(value)) {
    throw new TypeError('Expected turnFiles state to be a plain object')
  }
  if (value.cwd !== null && typeof value.cwd !== 'string') {
    throw new TypeError('Expected turnFiles state cwd to be string or null')
  }
  if (value.turn !== null && (typeof value.turn !== 'number' || !Number.isInteger(value.turn) || value.turn < 0)) {
    throw new TypeError('Expected turnFiles state turn to be a non-negative integer or null')
  }
  const files = parseTurnFilesMap(value.files)
  if (!isPlainObject(value.pending)) {
    throw new TypeError('Expected turnFiles state pending to be a plain object')
  }
  const pending = Object.fromEntries(
    Object.entries(value.pending).map(([callId, entry]) => [callId, parsePendingToolCall(entry)] as const),
  )
  return { cwd: value.cwd, turn: value.turn, files, pending }
}

export const turnFilesMapSchema: ZodType<TurnFilesMap> = defineZodLikeSchema<TurnFilesMap, ZodType<TurnFilesMap>>(parseTurnFilesMap)
export const turnFilesStateSchema: ZodType<TurnFilesState> = defineZodLikeSchema<TurnFilesState, ZodType<TurnFilesState>>(parseTurnFilesState)

/** Register the host session projection when `sessionProjections` is mounted. */
export function apply(ctx: Pick<Context, 'fiber' | 'inject'>): void {
  disableAutoSettingsForm(ctx)
  const services = ['sessionProjections'] satisfies (keyof Context)[]
  ctx.inject(services, (scoped: Pick<Context, (typeof services)[number] | 'effect' | 'logger'>) => {
    const start = () => {
      let disposed = false
      let handle: { dispose?: () => void | Promise<void> } | undefined
      void Promise.resolve(scoped.sessionProjections.register({
        key: TURN_FILES_PROJECTION_KEY,
        stateSchema: turnFilesStateSchema,
        stateVersion: 2,
        init: header => initTurnFiles(header),
        apply: applyTurnFilesEvent,
        wire: {
          viewSchema: turnFilesMapSchema,
          view: state => state.files,
          summary: false,
        },
      })).then(
        registered => {
          if (disposed) {
            void registered?.dispose?.()
            return
          }
          handle = registered
        },
        error => {
          const message = error instanceof Error ? error.message : String(error)
          scoped.logger?.warn?.('dsh-preview-file-navigation: failed to register turnFiles projection: %s', message)
        },
      )
      return () => {
        disposed = true
        const current = handle
        handle = undefined
        void current?.dispose?.()
      }
    }
    if (typeof scoped.effect === 'function') scoped.effect(start, 'dsh-preview-file-navigation: turnFiles projection')
    else start()
  })
}
