import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { IconPanelLeftOutlineMedium, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import { createProfilePreferences } from '@miorin/dsh-client-preferences/profile'
import { KnobRow, KnobsPanel, useKnobConfigForm, useKnobField } from '@miorin/dsh-plugin-knobs-ui'
import { useId, useSyncExternalStore } from 'react'
import { DEFAULT_VIEW, isSectionView, type FileSettings, type SectionView } from '../lib/default-view.js'
import type { Key } from './locale.js'

export const PACKAGE_NAME = '@miorin/dsh-preview-file-navigation'
const STORAGE_KEY = 'dsh.preview-file-navigation.default-view.v1'

function readLegacyView(): SectionView | undefined {
  const value = globalThis.window?.localStorage?.getItem(STORAGE_KEY)
  return isSectionView(value) ? value : undefined
}

/** Both slots can remount. Capture the first confirmed default unless the user already picked a view. */
export function createFileViews(form: ConfigForm<FileSettings>) {
  const saved = createProfilePreferences<FileSettings>(form, {
    defaultView: {
      defaultValue: DEFAULT_VIEW,
      validate: isSectionView,
      readLegacy: readLegacyView,
      clearLegacy(value) {
        if (readLegacyView() === value) window.localStorage.removeItem(STORAGE_KEY)
      },
    },
  })
  const defaultView = () => saved.getSnapshot().defaultView
  let current = saved.isReady() ? defaultView() : undefined
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const unwatch = saved.subscribe(() => {
    if (current !== undefined || !saved.isReady()) return
    current = defaultView()
    notify()
  })
  return {
    form, saved,
    currentView: () => current ?? defaultView(),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setView(next: SectionView) {
      current = next
      notify()
    },
    dispose() {
      unwatch()
      saved.dispose()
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
  const { form, saved } = views
  const { defaultView } = useSyncExternalStore(saved.subscribe, saved.getSnapshot)
  const { status } = useKnobConfigForm(form)
  const field = useKnobField({
    value: defaultView,
    status: status === 'ready' && !saved.isReady() ? 'loading' : status,
    writable: saved.isWritable(),
    save: next => saved.set('defaultView', next),
  })
  if (view !== 'page') return null
  return (
    <KnobsPanel scope={PACKAGE_NAME} heading={t('title')} styles={viewStyles}>
      <KnobRow
        data-dsh-default-view=""
        wrap="wide"
        icon={<IconPanelLeftOutlineMedium size={16} />}
        title={t('defaultView')}
        description={t('defaultViewHint')}
        feedback={field.rowFeedback(t, `${id}-status`)}
        control={
          <SegmentedControl<SectionView>
            id={id}
            className="dsh-file-views"
            label={`${t('title')} · ${t('defaultView')}`}
            value={defaultView}
            disabled={field.disabled}
            options={[
              { value: 'recent', label: t('recent'), title: t('showRecent') },
              { value: 'all', label: t('all'), title: t('showAll') },
              { value: 'collapsed', label: t('collapsed'), title: t('collapse') },
            ]}
            onChange={field.commit}
          />
        }
      />
    </KnobsPanel>
  )
}
