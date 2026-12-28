import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test, type TestContext } from 'node:test'
import { cloneElement } from 'react'
import {
  assertEightLocaleParity,
  createMemoryStorage,
  createObservableSource,
  createTestContext,
  installDomEnvironment,
  loadClientBundle,
} from '@miorin/dsh-plugin-test-kit'
import { leftFilesCss } from '../src/client/LeftFiles.css.ts'
import { dictionaries } from '../src/client/locale.ts'
import { scriptRuns } from '@miorin/dsh-client-micro-ui/script-runs'
import { NEXT_VIEW } from '../src/client/section-motion.ts'
import { ancestorActivities, buildRecentTreeRows } from '../lib/turn-files.js'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const clientUrl = new URL('../client.js', import.meta.url)
const viewKey = 'dsh.preview-file-navigation.default-view.v1'

function loadPlugin() {
  return loadClientBundle(clientUrl, { expectedId: manifest.name })
}

function withWindow(browser: unknown, fn: () => void) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { value: browser, configurable: true, writable: true })
  try {
    fn()
  } finally {
    if (prev !== undefined) Object.defineProperty(globalThis, 'window', prev)
    else Reflect.deleteProperty(globalThis, 'window')
  }
}

function apply(plugin: { apply(ctx: unknown): void }, mounted = createObservableSource('one')) {
  const ctx = createTestContext({
    activeLocale: 'zh',
    services: { sidebarRight: { mounted } },
  })
  plugin.apply(ctx)
  return {
    ctx,
    sidebar: ctx.slots.require('sidebar.footer.action'),
    settings: ctx.slots.require('plugins.bundle.config'),
    dispose() { ctx.disposeSync() },
  }
}

test('registers only the sidebar and the package settings and disposes both', () => {
  const { ctx, sidebar, settings, dispose } = apply(loadPlugin().plugin)
  assert.equal(ctx.slots.size, 2)
  assert.equal(ctx.slots.entries('plugins.bundle.config').length, 1)
  assert.equal(ctx.slots.entries('sidebar.footer.action').length, 1)
  assert.equal(sidebar.options.id, 'dsh-preview-file-navigation')
  assert.equal(settings.options.key, manifest.name)
  assert.equal(settings.options.locale, sidebar.options.locale)
  assert.equal(Object.keys(ctx.locale.getNamespace('dsh-preview-file-navigation') ?? {}).length, 8)
  dispose()
  ctx.assertClean()
})

test('the page takes its view at apply, before sidebar mount, and keeps manual choices across remounts', () => {
  const otherKey = 'dsh.session-list-toggle.default-view.v1'
  const env = installDomEnvironment({
    fromUrl: import.meta.url,
    initialStorage: { [otherKey]: 'all' },
  })
  const loaded = loadPlugin()
  const first = apply(loaded.plugin)
  const extraDisposers: Array<() => void> = []
  try {
    const preferences = first.settings.options.inject!().views as {
      currentView: () => string
      defaultView: () => string
      subscribe: (listener: () => void) => () => void
      setView: (next: string) => void
      saveDefaultView: (next: string) => boolean
    }
    const changes: string[][] = []
    const unsubscribe = preferences.subscribe(() => changes.push([preferences.currentView(), preferences.defaultView()]))
    assert.equal(preferences.defaultView(), 'recent')
    assert.equal(preferences.saveDefaultView('collapsed'), true)
    const { views } = first.sidebar.options.inject!() as { views: typeof preferences }
    assert.equal(views.currentView(), 'recent')
    views.setView(NEXT_VIEW[views.currentView() as keyof typeof NEXT_VIEW])
    assert.equal((first.sidebar.options.inject!().views as typeof preferences).currentView(), 'all')
    assert.equal((first.settings.options.inject!().views as typeof preferences).defaultView(), 'collapsed')
    assert.deepEqual(env.localStorage.snapshot(), { [otherKey]: 'all', [viewKey]: 'collapsed' })
    unsubscribe()

    for (const value of ['collapsed', 'all', 'recent']) {
      assert.equal(preferences.saveDefaultView(value), true)
      const next = apply(loaded.plugin)
      extraDisposers.push(() => {
        next.dispose()
        next.ctx.assertClean()
      })
      const nextPage = next.sidebar.options.inject!().views as typeof preferences
      assert.equal(nextPage.currentView(), value)
      nextPage.setView(NEXT_VIEW[value as keyof typeof NEXT_VIEW])
      assert.equal(nextPage.defaultView(), value)
      assert.equal(env.localStorage.getItem(viewKey), value)
      assert.equal(views.currentView(), 'all')
    }
    assert.deepEqual(changes, [['recent', 'collapsed'], ['all', 'collapsed']])
  } finally {
    for (const clean of extraDisposers.reverse()) clean()
    first.dispose()
    first.ctx.assertClean()
    env.restore()
  }
})

test('invalid or blocked storage falls back to this turn and never prevents manual navigation', () => {
  const blocked = () => { throw new Error('Storage denied') }
  const blockedStorage = createMemoryStorage()
  blockedStorage.setBlocked(true)
  const browsers: unknown[] = [
    undefined,
    {},
    { get localStorage() { return blocked() } },
    { localStorage: blockedStorage },
    ...['', 'ALL', 'all ', 'constructor', '__proto__'].map(value => {
      const storage = createMemoryStorage({ [viewKey]: value })
      storage.setBlocked({ write: true })
      return { localStorage: storage }
    }),
  ]
  const loaded = loadPlugin()
  for (const browser of browsers) {
    withWindow(browser, () => {
      const { ctx, sidebar, dispose } = apply(loaded.plugin)
      try {
        const views = sidebar.options.inject!().views as {
          currentView: () => string
          defaultView: () => string
          setView: (next: string) => void
          saveDefaultView: (next: string) => boolean
        }
        assert.equal(views.currentView(), 'recent')
        assert.equal(views.saveDefaultView('all'), false)
        assert.equal(views.defaultView(), 'recent')
        views.setView('collapsed')
        assert.equal(views.currentView(), 'collapsed')
      } finally {
        dispose()
        ctx.assertClean()
      }
    })
  }
})

test('the detail page keeps the saved option on failure, announces the error and supports retry', () => {
  const env = installDomEnvironment({
    fromUrl: import.meta.url,
    initialStorage: { [viewKey]: 'all' },
  })
  const loaded = loadPlugin()
  const roots = loaded.createRootManager()
  const { ctx, settings, dispose } = apply(loaded.plugin)
  try {
    const views = settings.options.inject!().views as {
      currentView: () => string
      saveDefaultView: (next: string) => boolean
    }
    const summaryRoot = roots.mountSlot(settings, {
      locale: ctx.locale,
      ownerProps: { view: 'summary' },
    })
    assert.ok(!summaryRoot.container.firstChild)
    summaryRoot.unmount()

    const pageRoot = roots.mountSlot(settings, {
      locale: ctx.locale,
      ownerProps: { view: 'page' },
    })
    const row = pageRoot.container.querySelector('[data-dsh-default-view]')
    assert.ok(row)
    assert.equal(row.getAttribute('data-dsh-default-view'), '')
    assert.equal(row.getAttribute('data-knobs-wrap'), 'wide')
    assert.equal(row.querySelector('.knobs-title')?.textContent, '默认视图')
    assert.equal(row.querySelector('.knobs-desc')?.textContent, '下次打开或刷新页面时生效。')

    const control = row.querySelector('[role="tablist"].dsh-file-views')
    assert.ok(control)
    const tabs = () => Array.from(row.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    assert.deepEqual(tabs().map(tab => tab.textContent), ['本轮文件', '全部文件', '收起'])
    const selected = () => tabs().map(tab => tab.getAttribute('aria-selected'))
    assert.deepEqual(selected(), ['false', 'true', 'false'])

    const feedback = () => pageRoot.container.querySelector('[role="alert"]')
    const controlWrap = row.querySelector('.knobs-control')
    assert.ok(controlWrap)

    env.localStorage.setBlocked({ write: true })
    roots.act(() => { tabs()[2].click() })
    const alert = feedback()
    assert.ok(alert)
    assert.equal(alert.textContent, dictionaries.zh.saveFailed)
    assert.equal(controlWrap.getAttribute('aria-describedby'), alert.id)
    assert.deepEqual(selected(), ['false', 'true', 'false'])

    // A silent no-op must not select the requested value either.
    const originalSetItem = env.localStorage.setItem
    env.localStorage.setBlocked(false)
    env.localStorage.setItem = () => {}
    roots.act(() => { tabs()[0].click() })
    assert.deepEqual(selected(), ['false', 'true', 'false'])
    assert.ok(feedback())

    env.localStorage.setItem = originalSetItem
    assert.equal(views.saveDefaultView('constructor'), false)
    assert.equal(env.localStorage.getItem(viewKey), 'all')

    roots.act(() => { tabs()[0].click() })
    assert.ok(!feedback())
    assert.deepEqual(selected(), ['true', 'false', 'false'])
    assert.equal(env.localStorage.getItem(viewKey), 'recent')
    assert.equal(views.currentView(), 'all')
  } finally {
    roots.unmountAll()
    dispose()
    ctx.assertClean()
    env.restore()
  }
})

test('all eight locales name the default view, its choices and save errors', () => {
  assertEightLocaleParity(dictionaries)
  for (const [locale, dict] of Object.entries(dictionaries)) {
    const options = [dict.recent, dict.all, dict.collapsed]
    assert.equal(new Set(options).size, 3, locale)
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

function setupSidebar(t: TestContext) {
  const env = installDomEnvironment({ fromUrl: import.meta.url })
  const loaded = loadClientBundle(clientUrl, {
    expectedId: manifest.name,
    primitiveOverrides: { classifyFileType: () => 'file', FileTypeIcon: () => null },
  })
  const mounted = createObservableSource('one')
  const { ctx, sidebar, dispose } = apply(loaded.plugin, mounted)
  const roots = loaded.createRootManager()
  t.after(() => {
    roots.unmountAll()
    dispose()
    ctx.assertClean()
    env.restore()
  })
  const projection = { values: { 'dshPreviewFileNavigation.turnFiles': { 'src/a.ts': 'read' } } }
  const sessions = {
    byId: { one: { cwd: '/one' }, two: { cwd: '/two' } },
    projectionsBySession: { one: projection, two: projection },
  }
  const ownerProps = {
    wide: true,
    useWorkspaces: (select: (state: { items: [] }) => unknown) => select({ items: [] }),
    useSessions: (select: (state: typeof sessions) => unknown) => select(sessions),
  }
  const slot = loaded.createSlotElement(sidebar, { locale: ctx.locale, ownerProps })
  const { views } = sidebar.options.inject!() as { views: { setView(view: 'recent' | 'collapsed'): void } }
  return { env, roots, mounted, ownerProps, slot, views }
}

test('new file titles skip scroll reads and reused titles reset on a workspace switch', t => {
  const { env, roots, mounted, slot } = setupSidebar(t)
  const scrollLeft = t.mock.getter(env.window.Element.prototype, 'scrollLeft')
  roots.mount(slot)
  const titles = Array.from(env.document.querySelectorAll<HTMLSpanElement>('.dsh-left-files__name'))
  assert.deepEqual(titles.map(title => title.textContent), ['src', 'a.ts'])
  const reads = scrollLeft.mock.calls.filter(call => titles.some(title => call.this === title))
  assert.equal(reads.length, 0)

  titles[0].scrollLeft = 12
  titles[1].scrollLeft = 20
  titles[1].dataset.scrolled = ''
  titles[1].dataset.clipped = ''
  roots.act(() => mounted.set('two'))
  for (const title of titles) {
    assert.ok(title.isConnected)
    assert.equal(title.scrollLeft, 0)
    assert.equal(title.dataset.scrolled, undefined)
    assert.equal(title.dataset.clipped, undefined)
  }
})

test('reopening restores the file offset only after the section has a bounded viewport', async t => {
  const { env, roots, slot, views } = setupSidebar(t)
  roots.mount(slot)
  const scroller = env.document.querySelector<HTMLElement>('.dsh-left-files__scroll')!
  scroller.scrollTop = 440
  roots.act(() => { scroller.dispatchEvent(new env.window.Event('scroll')) })
  roots.act(() => views.setView('collapsed'))
  const writes: number[] = []
  Object.defineProperty(scroller, 'scrollTop', {
    set(top: number) {
      if (scroller.isConnected && scroller.closest('.left-workspace-files[data-open]')) writes.push(top)
    },
  })
  roots.act(() => views.setView('recent'))
  await Promise.resolve()
  assert.deepEqual(writes, [440])
})

test('moving a focused file trigger between rail and header preserves keyboard focus', t => {
  const { env, roots, ownerProps, slot } = setupSidebar(t)
  ownerProps.wide = false
  const root = roots.mount(slot)
  const trigger = () => env.document.querySelector<HTMLButtonElement>('.left-workspace-files__trigger')!
  trigger().focus()
  ownerProps.wide = true
  root.rerender(cloneElement(slot))
  assert.ok(env.document.activeElement === trigger())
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

test('an unbound session removes the section and clears any pending trigger focus', t => {
  const { env, roots, mounted, slot } = setupSidebar(t)
  roots.mount(slot)
  const section = () => env.document.querySelector('.left-workspace-files')
  const trigger = section()?.querySelector<HTMLButtonElement>('.left-workspace-files__trigger')
  assert.ok(trigger)
  trigger.focus()
  roots.act(() => mounted.set('unbound'))
  assert.ok(!section())

  const outside = env.document.createElement('button')
  env.document.body.append(outside)
  outside.focus()
  roots.act(() => mounted.set('two'))
  assert.ok(section())
  assert.ok(env.document.activeElement === outside)
})

test('uses a row-level recent empty note across all locales', async () => {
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

  const locales = Object.entries(dictionaries)
  assert.equal(locales.length, 8)
  for (const [locale, dict] of locales) {
    assert.ok(dict.recentEmpty.length > 0, `${locale} recentEmpty must not be empty`)
    assert.doesNotMatch(dict.recentEmpty, /[.。]$/, `${locale} recentEmpty should omit trailing sentence period`)
    assert.equal('noSession' in dict, false, `${locale} should not retain unused noSession key`)
  }
})

test('connects workspaceFiles list, search, and file resource URLs with WorkspaceLocation and remote hostId', async () => {
  const ctx = createTestContext({
    activeLocale: 'en',
    services: {
      sidebarRight: { mounted: {} },
      sessions: { binding: () => undefined },
    },
  })
  const loaded = loadPlugin()
  loaded.plugin.apply(ctx)
  try {
    const { createSessionFiles, fileAddressFor } = loaded.plugin as unknown as {
      fileAddressFor: (sessionId: string, cwd: string | undefined, path: string, hostId?: string) => string
      createSessionFiles: (
        remote: { workspaceFiles: { list: Function; search: Function } },
        sidebarRight: { mounted: { getSnapshot: () => string }; openResource: (addr: string) => void },
        sidebarRightTabs: { candidates: (addr: string) => string[] },
        sessionId: string,
        root: string,
        hostId?: string,
      ) => {
        list: (path: string, signal: AbortSignal) => Promise<unknown[]>
        search: (query: string, signal: AbortSignal) => Promise<unknown[]>
        open: (path: string) => boolean
      }
    }
    assert.equal(
      fileAddressFor('s1', '/local/repo', 'src/a.ts'),
      'dsh-resource://file/session/s1//local/repo/src/a.ts',
    )
    assert.equal(
      fileAddressFor('s1', '/remote/repo', 'src/a.ts', 'ssh-1'),
      'dsh-resource://file/session/s1//remote/repo/src/a.ts?host=ssh-1',
    )
    const calls: unknown[] = []
    const opened: string[] = []
    const remote = {
      workspaceFiles: {
        list: async (sessionId: string, location: unknown) => {
          calls.push(['list', sessionId, location])
          return { ok: true, value: { entries: [{ name: '.hidden', type: 'file' }, { name: 'a.ts', type: 'file' }] } }
        },
        search: async (sessionId: string, location: unknown, req: unknown) => {
          calls.push(['search', sessionId, location, req])
          return { ok: true, value: { matches: [{ path: 'src/a.ts', type: 'file' }] } }
        },
      },
    }
    const sidebarRight = { mounted: { getSnapshot: () => 's1' }, openResource: (addr: string) => { opened.push(addr) } }
    const sidebarRightTabs = { candidates: () => ['preview'] }
    const localFiles = createSessionFiles(remote, sidebarRight, sidebarRightTabs, 's1', '/local/repo')
    assert.deepEqual(await localFiles.list('/local/repo/src', new AbortController().signal), [{ name: 'a.ts', type: 'file' }])
    assert.deepEqual(await localFiles.search('a.ts', new AbortController().signal), [{ path: 'src/a.ts', type: 'file' }])
    assert.equal(localFiles.open('src/a.ts'), true)

    const remoteFiles = createSessionFiles(remote, sidebarRight, sidebarRightTabs, 's1', '/remote/repo', 'ssh-1')
    assert.deepEqual(await remoteFiles.list('/remote/repo/src', new AbortController().signal), [{ name: 'a.ts', type: 'file' }])
    assert.deepEqual(await remoteFiles.search('a.ts', new AbortController().signal), [{ path: 'src/a.ts', type: 'file' }])
    assert.equal(remoteFiles.open('src/a.ts'), true)

    assert.deepEqual(calls, [
      ['list', 's1', { path: '/local/repo/src' }],
      ['search', 's1', { path: '/local/repo' }, { query: 'a.ts', excludedPaths: ['.git', '.hg', '.svn', '.pnpm-store', 'node_modules'], includeHidden: false, respectGitignore: true }],
      ['list', 's1', { path: '/remote/repo/src', hostId: 'ssh-1' }],
      ['search', 's1', { path: '/remote/repo', hostId: 'ssh-1' }, { query: 'a.ts', excludedPaths: ['.git', '.hg', '.svn', '.pnpm-store', 'node_modules'], includeHidden: false, respectGitignore: true }],
    ])
    assert.deepEqual(opened, [
      'dsh-resource://file/session/s1//local/repo/src/a.ts',
      'dsh-resource://file/session/s1//remote/repo/src/a.ts?host=ssh-1',
    ])
  } finally {
    ctx.disposeSync()
  }
})
