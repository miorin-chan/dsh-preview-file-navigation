import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Script } from 'node:vm'
import { test } from 'node:test'
import * as jsx from 'react/jsx-runtime'
import { leftFilesCss } from '../src/client/LeftFiles.css.ts'
import { dictionaries } from '../src/client/locale.ts'
import { scriptRuns } from '../src/client/script-runs.ts'
import { NEXT_VIEW } from '../src/client/section-motion.ts'
import { ancestorActivities, buildRecentTreeRows } from '../lib/turn-files.js'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const viewKey = 'dsh.preview-file-navigation.default-view.v1'

async function client(browser = {}, react = {}) {
  let registration
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const window = Object.create(browser)
  window.__ModuleLoader__ = { load(entry) { registration = entry } }
  new Script(source).runInNewContext({ window })
  assert.equal(registration?.id, manifest.name)
  return registration.factory(id => {
    if (id === 'react') return react
    if (id === 'react/jsx-runtime') return jsx
    if (id === '@deepseek-ai/dsh-client-ui-primitives') return { SegmentedControl: 'SegmentedControl' }
    assert.equal(id, 'react-dom')
    return {}
  })
}

function apply(plugin) {
  const effects = []
  const entries = new Map()
  const dictionaries = new Map()
  const ctx = {
    effect: effect => effects.push(effect()),
    sidebarRight: { mounted: {} },
    locale: { register: (id, labels) => {
      dictionaries.set(id, labels)
      return () => dictionaries.delete(id)
    } },
    slots: {
      inject: (slot, setup) => {
        assert.ok(['sidebar.footer.action', 'plugins.bundle.config'].includes(slot))
        return setup()
      },
      register: (options, component) => {
        entries.set(options.name, { options, component })
        return () => entries.delete(options.name)
      },
    },
  }
  plugin.apply(ctx)
  return {
    entries, dictionaries,
    sidebar: entries.get('sidebar.footer.action'),
    settings: entries.get('plugins.bundle.config'),
    dispose() { for (const dispose of effects.reverse()) dispose() },
  }
}

test('registers only the sidebar and the package settings and disposes both', async () => {
  const { entries, dictionaries, sidebar, settings, dispose } = apply(await client())
  assert.deepEqual([...entries.keys()].sort(), ['plugins.bundle.config', 'sidebar.footer.action'])
  assert.equal(sidebar.options.id, 'dsh-preview-file-navigation')
  assert.equal(settings.options.key, manifest.name)
  assert.equal(settings.options.locale, sidebar.options.locale)
  assert.equal(Object.keys(dictionaries.get('dsh-preview-file-navigation')).length, 8)
  dispose()
  assert.equal(entries.size, 0)
  assert.equal(dictionaries.size, 0)
})

test('the page takes its view at apply, before sidebar mount, and keeps manual choices across remounts', async () => {
  const otherKey = 'dsh.session-list-toggle.default-view.v1'
  const storage = new Map([[otherKey, 'all']])
  const plugin = await client({ localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } })
  const { settings, sidebar } = apply(plugin)
  const preferences = settings.options.inject().views
  const changes = []
  const unsubscribe = preferences.subscribe(() => changes.push([preferences.currentView(), preferences.defaultView()]))
  assert.equal(preferences.defaultView(), 'recent')
  assert.equal(preferences.saveDefaultView('collapsed'), true)
  const { views } = sidebar.options.inject()
  assert.equal(views.currentView(), 'recent')
  views.setView(NEXT_VIEW[views.currentView()])
  assert.equal(sidebar.options.inject().views.currentView(), 'all')
  assert.equal(settings.options.inject().views.defaultView(), 'collapsed')
  assert.deepEqual([...storage], [[otherKey, 'all'], [viewKey, 'collapsed']])
  unsubscribe()

  for (const value of ['collapsed', 'all', 'recent']) {
    assert.equal(preferences.saveDefaultView(value), true)
    const nextPage = apply(plugin).sidebar.options.inject().views
    assert.equal(nextPage.currentView(), value)
    nextPage.setView(NEXT_VIEW[value])
    assert.equal(nextPage.defaultView(), value)
    assert.equal(storage.get(viewKey), value)
    assert.equal(views.currentView(), 'all')
  }
  assert.deepEqual(changes, [['recent', 'collapsed'], ['all', 'collapsed']])
})

test('invalid or blocked storage falls back to this turn and never prevents manual navigation', async () => {
  const blocked = () => { throw new Error('Storage denied') }
  for (const browser of [
    {},
    { get localStorage() { return blocked() } },
    { localStorage: { getItem: blocked, setItem: blocked } },
    ...['', 'ALL', 'all ', 'constructor', '__proto__'].map(value => ({ localStorage: { getItem: () => value } })),
  ]) {
    const { views } = apply(await client(browser)).sidebar.options.inject()
    assert.equal(views.currentView(), 'recent')
    assert.equal(views.saveDefaultView('all'), false)
    assert.equal(views.defaultView(), 'recent')
    views.setView('collapsed')
    assert.equal(views.currentView(), 'collapsed')
  }
})

test('the detail page keeps the saved option on failure, announces the error and supports retry', async () => {
  let saved = 'all'
  let failed = false
  const localStorage = {
    getItem: () => saved,
    setItem: (_key, value) => { throw new Error(`Cannot save ${value}`) },
  }
  const { settings } = apply(await client({ localStorage }, {
    useId: () => 'files',
    useState: () => [failed, next => { failed = next }],
    useSyncExternalStore: (_, snapshot) => snapshot(),
  }))
  const props = { ...settings.options.inject(), t: key => dictionaries.zh[key] }
  assert.equal(settings.component({ ...props, view: 'summary' }), null)
  const row = () => settings.component({ ...props, view: 'page' }).props.children.props
  assert.equal(row()['data-dsh-default-view'], '')
  assert.equal(row().wrap, 'wide')
  assert.equal(row().title, '默认视图')
  assert.equal(row().description, '下次打开或刷新页面时生效。')
  assert.equal(row().control.type, 'SegmentedControl')
  const control = row().control.props
  assert.deepEqual(Array.from(control.options, option => option.label), ['本轮文件', '全部文件', '收起'])
  assert.equal(control.value, 'all')
  control.onChange('collapsed')
  assert.equal(row().feedback.tone, 'alert')
  assert.equal(row().feedback.text, dictionaries.zh.saveFailed)
  assert.equal(row().control.props.value, 'all')
  localStorage.setItem = () => {} // A silent no-op must not select the requested value either.
  control.onChange('recent')
  assert.equal(row().control.props.value, 'all')
  localStorage.setItem = (_, value) => { saved = value }
  control.onChange('constructor')
  assert.equal(saved, 'all')
  control.onChange('recent')
  assert.equal(row().feedback, undefined)
  assert.equal(row().control.props.value, 'recent')
  assert.equal(saved, 'recent')
  assert.equal(props.views.currentView(), 'all')
})

test('all eight locales name the default view, its choices and save errors', () => {
  for (const [locale, dict] of Object.entries(dictionaries)) {
    const options = [dict.recent, dict.all, dict.collapsed]
    assert.equal(new Set(options).size, 3, locale)
    for (const text of [dict.defaultView, dict.defaultViewHint, dict.saveFailed, ...options]) assert.ok(text.trim(), locale)
  }
  const { defaultView, defaultViewHint, recent, all, collapsed } = dictionaries.en
  assert.equal(defaultView, 'Default view')
  assert.equal(defaultViewHint, 'Takes effect the next time you open or reload the page.')
  assert.deepEqual([recent, all, collapsed], ['This turn', 'All files', 'Collapsed'])
  assert.equal(dictionaries.en.loading, 'Loading…')
})

test('package patch leaves the native right sidebar plugin active', async () => {
  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(patch, /ui-sidebar-files|disabled:/)
  assert.ok(patch.includes(`name: '${manifest.name}'`))
  assert.equal(typeof (await import('../index.js')).apply, 'function')
})

test('tree lines draw a native hairline for every ancestor level, through each ancestor icon centre', () => {
  // Regression: each row drew only its parent's guide, left of the icon, so ancestor lines broke across subtrees.
  const guides = leftFilesCss.match(/\.dsh-left-files__notice::before \{([^}]+)\}/)?.[1] ?? ''
  assert.match(leftFilesCss, /\.dsh-left-files__row\[aria-level\]:not\(\[aria-level='1'\]\)::before,/)
  assert.match(guides, /inset-inline-start: 24px;/)
  assert.match(guides, /inline-size: max\(0px, calc\(var\(--left-files-content-start\) \+ var\(--left-files-indent\) - 25px\)\);/)
  assert.match(guides, /background-image: repeating-linear-gradient\([\s\S]*var\(--dsw-alias-border-l3\) 0 0\.5px,\s*transparent 0\.5px var\(--left-files-step\)/)
  assert.match(leftFilesCss, /:dir\(rtl\)::before \{\s*--left-files-guide-direction: to left;/)
  assert.match(leftFilesCss, /\.dsh-left-files__row \{\s*--left-files-content-start: 16px;/)
})

test('activity markers share one size and accent colour, hollow for read and filled for any write', () => {
  const rule = (selector: string) => leftFilesCss.match(new RegExp(`(?<!,)\\n${selector.replace(/[[\]()]/g, '\\$&')} \\{([^}]+)\\}`))?.[1] ?? ''
  const base = rule(".dsh-left-files__activity")
  assert.match(base, /border: 1\.5px solid currentColor;/)
  assert.match(base, /box-sizing: border-box;/)
  assert.match(base, /color: var\(--dsw-alias-state-business-primary\);/)
  assert.match(leftFilesCss, /\.dsh-left-files__activity\[data-activity='write'\],\s*\.dsh-left-files__activity\[data-activity='both'\]\s*\{\s*background: currentColor;\s*\}/)
  // Regression: collapsed folders drew a smaller marker, and written files switched to the warn colour.
  assert.doesNotMatch(leftFilesCss, /data-activity-scope/)
  assert.doesNotMatch(leftFilesCss, /\.dsh-left-files__activity[^{]*\{[^}]*warn-primary/)
  assert.doesNotMatch(leftFilesCss, /\.dsh-left-files__activity\[data-activity='read'\]/)
})

test('read-only rows step back one grey level while written rows keep the primary label', () => {
  assert.match(leftFilesCss, /\.dsh-left-files__row\[data-read-only\] > \.dsh-left-files__label \{\s*color: var\(--dsw-alias-label-secondary\);/)
  const ancestors = ancestorActivities({ 'docs/a.md': 'read', 'src/a.ts': 'read', 'src/b.ts': 'write' })
  assert.equal(ancestors.get('docs'), 'read')
  assert.equal(ancestors.get('src'), 'both')
})

test('section tri-state cycles all -> collapsed -> recent -> all and uses hollow triangle for recent', async () => {
  assert.deepEqual(NEXT_VIEW, { all: 'collapsed', collapsed: 'recent', recent: 'all' })
  const source = await readFile(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  assert.match(source, /\.left-workspace-files__trigger\[data-view='recent'\] \.left-workspace-files__arrow path \{\s*fill-opacity:\s*0;\s*stroke-opacity:\s*1;\s*\}/)
})

test('the footer row wraps in the collapsed rail too, so its buttons stack instead of overflowing 56px', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /> \.left-workspace-files-anchor > \.left-workspace-files\)\s*\{\s*flex-wrap:\s*wrap;/)
  assert.doesNotMatch(source, /:not\(\[data-rail\]\)\)\s*\{\s*flex-wrap/)
})

test('sidebar panes preserve a definite height, share unused space, and split evenly when both overflow', async () => {
  const source = await readFile(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  assert.match(source, /\[data-sidebar-scrollport\] :has\(> \[data-sidebar-list-area\] \+ \.left-workspace-files\[data-open\]\) \{\s*block-size:\s*100%;\s*\}/)
  assert.match(source, /\[data-sidebar-scrollport\] \[data-sidebar-list-area\]:has\(\+ \.left-workspace-files\[data-open\]\) \{\s*flex:\s*1 1 0;\s*min-block-size:\s*0;\s*max-block-size:\s*max-content;\s*\}/)
  assert.match(source, /\[data-sidebar-list-area\] \+ \.left-workspace-files\[data-open\] \{\s*display:\s*flex;\s*flex:\s*1 1 0;\s*flex-direction:\s*column;\s*min-block-size:\s*0;\s*\}/)
  assert.match(source, /\[data-sidebar-list-area\] \+ \.left-workspace-files\[data-open\]\[data-view='recent'\]:not\(\[data-searching\]\) \{\s*max-block-size:\s*max-content;\s*\}/)
  assert.doesNotMatch(source, /max-block-size:\s*50%;/)
  assert.match(source, /\.left-workspace-files \[data-left-files-pane\] \{\s*flex:\s*1 1 auto;\s*min-height:\s*0;\s*display:\s*flex;\s*flex-direction:\s*column;\s*\}/)
})

test('builds pruned recent tree and bubbles ancestor directory activities', () => {
  const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
  const files = {
    'src/client/index.tsx': 'write',
    'src/shared/types.ts': 'read',
    'README.md': 'read',
  }

  const ancestors = ancestorActivities(files)
  assert.equal(ancestors.get('src/client'), 'write')
  assert.equal(ancestors.get('src/shared'), 'read')
  assert.equal(ancestors.get('src'), 'both')

  const expandedRows = buildRecentTreeRows(files, new Set(), byName)
  assert.deepEqual(
    expandedRows.map(row => `${row.depth}:${row.type}:${row.path}`),
    [
      '0:directory:src',
      '1:directory:src/client',
      '2:file:src/client/index.tsx',
      '1:directory:src/shared',
      '2:file:src/shared/types.ts',
      '0:file:README.md',
    ],
  )

  const collapsedRows = buildRecentTreeRows(files, new Set(['src/client']), byName)
  assert.deepEqual(
    collapsedRows.map(row => `${row.depth}:${row.type}:${row.path}`),
    [
      '0:directory:src',
      '1:directory:src/client',
      '1:directory:src/shared',
      '2:file:src/shared/types.ts',
      '0:file:README.md',
    ],
  )
})

test('hover-capable file rows drop the ellipsis so the marquee can reveal the suffix', () => {
  const hoverClip = /@media \(hover: hover\)\s*\{\s*\.dsh-left-files__row:hover \.dsh-left-files__name\s*\{\s*text-overflow: clip;/
  assert.ok(hoverClip.test(leftFilesCss))
})

test('marks alphabetic runs of workspace titles for size and weight balancing, leaving CJK runs alone', () => {
  assert.deepEqual(scriptRuns('default-workspace'), [{ text: 'default-workspace', script: 'alphabetic' }])
  assert.deepEqual(scriptRuns('默认工作区'), [{ text: '默认工作区', script: 'cjk' }])
  assert.deepEqual(scriptRuns('my-app 前端'), [
    { text: 'my-app ', script: 'alphabetic' },
    { text: '前端', script: 'cjk' },
  ])
})

test('hides unbound workspace files section and uses a row-level recent empty note across all locales', async () => {
  const emptyRule = leftFilesCss.match(/\.dsh-left-files__empty \{([^}]+)\}/)?.[1] ?? ''
  assert.match(emptyRule, /block-size:\s*28px;/)
  assert.match(emptyRule, /padding-inline:\s*calc\(var\(--dsh-sidebar-row-padding,\s*12px\) \+ 16px \+ var\(--dsh-sidebar-label-gap,\s*6px\) - 6px\) 6px;/)
  assert.match(emptyRule, /color:\s*var\(--dsw-alias-label-caption\);/)
  assert.match(emptyRule, /font-size:\s*12px;/)
  assert.match(emptyRule, /line-height:\s*28px;/)
  assert.doesNotMatch(leftFilesCss, /\.dsh-left-files__empty > svg/)

  const leftFilesSource = await readFile(new URL('../src/client/LeftFiles.tsx', import.meta.url), 'utf8')
  assert.match(leftFilesSource, /<div className="dsh-left-files__empty" data-left-files-empty="recent" role="status">\s*\{t\('recentEmpty'\)\}\s*<\/div>/)
  assert.doesNotMatch(leftFilesSource, /IconFolderOpenOutlineRegular/)
  assert.doesNotMatch(leftFilesSource, /renderNotice\('recentEmpty'/)

  const indexSource = await readFile(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  assert.match(indexSource, /const hasWorkspace = root !== undefined && session !== undefined/)
  assert.match(indexSource, /if \(!hasWorkspace\) return/)
  assert.match(indexSource, /\{hasWorkspace && createPortal\(/)
  assert.doesNotMatch(indexSource, /data-left-files-empty="no-session"/)

  const locales = Object.entries(dictionaries)
  assert.equal(locales.length, 8)
  for (const [locale, dict] of locales) {
    assert.ok(dict.recentEmpty.length > 0, `${locale} recentEmpty must not be empty`)
    assert.doesNotMatch(dict.recentEmpty, /[.。]$/, `${locale} recentEmpty should omit trailing sentence period`)
    assert.equal('noSession' in dict, false, `${locale} should not retain unused noSession key`)
  }
})
