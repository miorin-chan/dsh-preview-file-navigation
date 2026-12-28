import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { IconPanelLeftOutlineMedium, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives'
import { createPreferenceField, enumPreferenceCodec, resolveLocalStorage } from '@miorin/dsh-client-preferences'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'
import { useId, useState, useSyncExternalStore } from 'react'
import type { Key } from './locale.js'
import type { SectionView } from './section-motion.js'

export const PACKAGE_NAME = '@miorin/dsh-preview-file-navigation'
const STORAGE_KEY = 'dsh.preview-file-navigation.default-view.v1'
const viewCodec = enumPreferenceCodec(['recent', 'all', 'collapsed'] as const, 'recent')

/** Both slots can remount. Only a new page starts its current view from the saved preference. */
export function createFileViews() {
  const savedField = createPreferenceField({
    key: STORAGE_KEY,
    codec: viewCodec,
    onWriteFailure: 'keep',
  })
  let current = savedField.getSnapshot()
  const listeners = new Set<() => void>()
  function notify() {
    for (const listener of listeners) listener()
  }
  const unwatch = savedField.subscribe(notify)
  return {
    currentView: () => current,
    defaultView: () => savedField.getSnapshot(),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setView(next: SectionView) {
      current = next
      notify()
    },
    saveDefaultView(next: SectionView): boolean {
      if (!viewCodec.validate?.(next)) return false
      const storage = resolveLocalStorage()
      if (!storage) return false
      try {
        storage.setItem(STORAGE_KEY, next)
        if (storage.getItem(STORAGE_KEY) !== next) return false
      } catch {
        return false
      }
      savedField.sync()
      return savedField.getSnapshot() === next
    },
    dispose() {
      unwatch()
      savedField.dispose()
      listeners.clear()
    },
  }
}

export type FileViews = ReturnType<typeof createFileViews>

const viewStyles = `
  .dsh-file-views {
    grid-auto-columns: minmax(0, 1fr);
    min-width: 0;
  }
  .dsh-file-views [role='tab'] {
    min-width: 0;
    min-height: 28px;
    height: auto;
    padding-inline: 8px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
`

interface SettingsProps extends PluginConfigViewProps {
  readonly views: FileViews
  readonly t: (key: Key) => string
}

export function DefaultViewSettings({ view, views, t }: SettingsProps) {
  const id = useId()
  const saved = useSyncExternalStore(views.subscribe, views.defaultView)
  const [failed, setFailed] = useState(false)
  if (view !== 'page') return null
  return (
    <KnobsPanel scope={PACKAGE_NAME} heading={t('title')} note={t('localOnly')} styles={viewStyles}>
      <KnobRow
        data-dsh-default-view=""
        wrap="wide"
        icon={<IconPanelLeftOutlineMedium size={16} />}
        title={t('defaultView')}
        description={t('defaultViewHint')}
        feedback={failed ? { id: `${id}-error`, tone: 'alert', text: t('saveFailed') } : undefined}
        control={
          <SegmentedControl<SectionView>
            id={id}
            className="dsh-file-views"
            label={`${t('title')} · ${t('defaultView')}`}
            value={saved}
            options={[
              { value: 'recent', label: t('recent'), title: t('showRecent') },
              { value: 'all', label: t('all'), title: t('showAll') },
              { value: 'collapsed', label: t('collapsed'), title: t('collapse') },
            ]}
            onChange={next => setFailed(!views.saveDefaultView(next))}
          />
        }
      />
    </KnobsPanel>
  )
}
