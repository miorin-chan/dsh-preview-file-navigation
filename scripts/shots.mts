import assert from 'node:assert/strict'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { byLabel, bySel, chatNode, click, composer, fixtureText, pointerAway, sendMessage, setWindowViewport, startDemoConversation, windowTarget, workspaceName, type Page, type Pilot, type SceneContext, type ShotLocale } from '@miorin/dsh-plugin-shots'

const files = (locale: ShotLocale) => locale === 'zh' ? {
  'design/release-colors.css': ':root {\n  --accent: #2f6d68;\n  --surface: #f3f7f5;\n}\n',
  'design/release-icons.md': '# 图标清单\n\n- 检查聚焦样式\n',
  'docs/release-checklist.md': '# 发布前核对清单\n\n- 复查变更说明\n- 检查键盘导航\n- 对照浅色与深色主题\n',
  'docs/contributing.md': '# 参与贡献\n',
  'README.md': '# 发布工作区\n',
} : {
  'design/release-colors.css': ':root {\n  --accent: #2f6d68;\n  --surface: #f3f7f5;\n}\n',
  'design/release-icons.md': '# Icon checklist\n\n- Check focus styles\n',
  'docs/release-checklist.md': '# Pre-release checklist\n\n- Review the change notes\n- Check keyboard navigation\n- Compare light and dark themes\n',
  'docs/contributing.md': '# Contributing\n',
  'README.md': '# Release Workspace\n',
}
const expectedPath = 'docs/release-checklist.md'
const checklistHeading = (locale: ShotLocale) => locale === 'zh' ? '发布前核对清单' : 'Pre-release checklist'
const trigger = bySel('.left-workspace-files__trigger')
const search = bySel('.left-workspace-files__search-open')
const searchClose = bySel('.left-workspace-files__search-close')
const searchHeader = bySel('.left-workspace-files__header')
const input = '.left-workspace-files__search-input:not(:disabled)'
const section = bySel('.left-workspace-files:not([data-rail])')
const result = bySel(`.dsh-left-files__row[data-path="${expectedPath}"]`)
const query = 'release'

const turnToolLines = (locale: ShotLocale) => [
  '!tool read {"file_path":"design/release-colors.css"}',
  '!tool read {"file_path":"docs/contributing.md"}',
  '!tool read {"file_path":"docs/release-checklist.md"}',
  locale === 'zh'
    ? '!tool edit {"file_path":"docs/release-checklist.md","old_string":"- 复查变更说明","new_string":"- 复查变更说明与截图"}'
    : '!tool edit {"file_path":"docs/release-checklist.md","old_string":"- Review the change notes","new_string":"- Review the change notes and screenshots"}',
  '!tool read {"file_path":"README.md"}',
]

async function openSearch(page: Page) {
  await page.waitFor(`Boolean(${search})`)
  assert.equal(typeof await page.click(search), 'object', 'Could not open the Workspace Files search')
  await page.waitFor(`Boolean(${bySel(input)})`)
}

async function closeSearchIfOpen(page: Page) {
  if (await page.eval(`(${search})?.getAttribute('aria-expanded') === 'true'`)) {
    assert.equal(typeof await page.click(searchClose), 'object', 'Could not close the Workspace Files search')
    await page.waitFor(`(${search})?.getAttribute('aria-expanded') === 'false'`)
  }
}

async function sendMultilineTurn(page: Page, lines: readonly string[], locale: ShotLocale) {
  const text = fixtureText(locale)
  const previousReplies = Number(await page.eval(
    `[...document.querySelectorAll('[data-chat-node-key]')].filter(row => row.innerText.includes(${JSON.stringify(text.reply)})).length`,
  ))
  await click(page, bySel(composer), 'message composer')
  for (const [index, line] of lines.entries()) {
    if (index > 0) {
      await page.session.send('Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8, text: '\r', unmodifiedText: '\r',
      })
      await page.session.send('Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8,
      })
    }
    await page.session.send('Input.insertText', { text: line })
  }
  await page.waitFor(`(() => {
    const text = document.querySelector(${JSON.stringify(composer)})?.innerText ?? ''
    return ${JSON.stringify(lines)}.every(line => text.includes(line))
  })()`)
  const send = byLabel(text.send)
  await page.waitFor(`(() => { const button = ${send}; return button && !button.disabled })()`)
  await click(page, send, 'send message')
  await page.waitFor(
    `[...document.querySelectorAll('[data-chat-node-key]')].filter(row => row.innerText.includes(${JSON.stringify(text.reply)})).length > ${previousReplies} && Boolean(${chatNode(text.reply)})`,
    30_000,
  )
}

const windowPrompt = (locale: ShotLocale) => locale === 'zh'
  ? '请核对工作区文档并更新发布前检查清单。'
  : 'Review the workspace docs and update the pre-release checklist.'

const windowReply = (locale: ShotLocale) => locale === 'zh'
  ? '已核对工作区文档，并在发布前检查清单中补上截图核对项。'
  : 'Reviewed the workspace docs and added the screenshot check to the pre-release checklist.'

const pilot: Pilot = {
  locales: ['zh', 'en'],
  model: ({ locale, pick }) => ({
    modelName: 'DeepSeek',
    turns: [{
      match: windowPrompt(locale),
      toolCalls: [
        { name: 'read', arguments: '{"file_path":"design/release-colors.css"}' },
        { name: 'read', arguments: '{"file_path":"docs/contributing.md"}' },
        { name: 'read', arguments: '{"file_path":"docs/release-checklist.md"}' },
        {
          name: 'edit',
          arguments: JSON.stringify({
            file_path: 'docs/release-checklist.md',
            old_string: pick('- 复查变更说明', '- Review the change notes'),
            new_string: pick('- 复查变更说明与截图', '- Review the change notes and screenshots'),
          }),
        },
        { name: 'read', arguments: '{"file_path":"README.md"}' },
      ],
      reply: windowReply(locale),
    }],
  }),
  async seed({ home, workspace }, context) {
    // The mock calls read and edit directly. DSH 0.4.1 defaults to run_code only.
    await appendFile(join(home, 'profiles/web/cordis.patch.yml'), `- id: agent-preset-registry
  config:
    default: standard
    legacyEnabled: true
`)
    for (const [path, content] of Object.entries(files(context.locale))) {
      const absolute = join(workspace, path)
      await mkdir(dirname(absolute), { recursive: true })
      await writeFile(absolute, content)
    }
  },
  scenes: [
    {
      id: 'entry',
      async capture(page, context) {
        await startDemoConversation(page, context.locale)
        await page.waitFor(`Boolean(${search}) && Boolean(${trigger})`)
        const witness = await page.waitFor(`(() => {
          const button = ${trigger}
          const search = ${search}
          if (button?.innerText.trim() !== ${JSON.stringify(workspaceName(context.locale))} || search?.getAttribute('aria-expanded') !== 'false') return false
          return { workspace: button.innerText.trim(), view: button.dataset.view, search: search.getAttribute('aria-label') }
        })()`)
        return { finder: searchHeader, padding: 4, witness }
      },
    },
    {
      id: 'main',
      async capture(page, context) {
        if (!(await page.eval(`Boolean(${search})`))) await startDemoConversation(page, context.locale)
        await openSearch(page)
        assert.equal(await page.typeInto(input, query), 'input', 'Could not enter the file search query')
        await page.waitFor(`Boolean(${result})`)
        assert.equal(typeof await page.click(result), 'object', 'Could not open the Markdown search result')
        const witness = await page.waitFor(`(() => {
          const browser = ${section}
          const input = browser?.querySelector(${JSON.stringify(input)})
          const rows = [...browser.querySelectorAll('[role="group"] .dsh-left-files__row')].map(el => ({
            path: el.dataset.path, name: el.querySelector('.dsh-left-files__name')?.innerText,
          }))
          const previewHeading = [...document.querySelectorAll('h1')].find(el => el.innerText === ${JSON.stringify(checklistHeading(context.locale))})
          if (input?.value !== ${JSON.stringify(query)} || rows.length !== 3 || !previewHeading || !(${result})) return false
          return { query: input.value, rows, previewHeading: previewHeading.innerText, opened: (${result}).dataset.path }
        })()`)
        return { finder: section, frame: [searchHeader, bySel('.left-workspace-files [role="group"]')], padding: 8, witness }
      },
    },
    {
      id: 'turn-files',
      async capture(page, context) {
        if (!(await page.eval(`Boolean(${search})`))) await startDemoConversation(page, context.locale)
        await closeSearchIfOpen(page)
        await sendMultilineTurn(page, turnToolLines(context.locale), context.locale)
        for (let step = 0; step < 3; step += 1) {
          if (await page.eval(`(${trigger})?.dataset.view === 'recent'`)) break
          assert.equal(typeof await page.click(trigger), 'object', 'Could not switch Workspace Files to recent view')
        }
        await pointerAway(page)
        await page.eval(`(${section})?.contains(document.activeElement) && document.activeElement?.blur?.()`)
        const witness = await page.waitFor(`(() => {
          const browser = ${section}
          const button = ${trigger}
          const searchBtn = ${search}
          const tree = browser?.querySelector('[role="tree"]')
          const count = button?.querySelector('.left-workspace-files__count')?.innerText.trim()
          const workspace = button?.querySelector('.left-workspace-files__title')?.innerText.trim()
          if (!browser || !tree || button?.dataset.view !== 'recent' || searchBtn?.getAttribute('aria-expanded') !== 'false' || count !== '4') {
            return false
          }
          const rows = [...tree.querySelectorAll('.dsh-left-files__row')].map(el => ({
            path: el.dataset.path,
            type: el.dataset.type,
            readOnly: el.hasAttribute('data-read-only'),
            activity: el.querySelector('.dsh-left-files__activity')?.dataset.activity ?? null,
          }))
          const expected = [
            { path: 'design', type: 'directory', readOnly: true, activity: null },
            { path: 'design/release-colors.css', type: 'file', readOnly: true, activity: 'read' },
            { path: 'docs', type: 'directory', readOnly: false, activity: null },
            { path: 'docs/contributing.md', type: 'file', readOnly: true, activity: 'read' },
            { path: 'docs/release-checklist.md', type: 'file', readOnly: false, activity: 'both' },
            { path: 'README.md', type: 'file', readOnly: true, activity: 'read' },
          ]
          if (JSON.stringify(rows) !== JSON.stringify(expected)) return false
          return { workspace, count, view: button.dataset.view, rows }
        })()`)
        return { finder: section, frame: [searchHeader, bySel('.left-workspace-files [role="tree"]')], padding: 8, witness }
      },
    },
    {
      id: 'window',
      explicit: true,
      async capture(page, context) {
        await setWindowViewport(page)
        await closeSearchIfOpen(page)
        const reply = windowReply(context.locale)
        if (!(await page.eval(`Boolean(${chatNode(reply)})`))) {
          await sendMessage(page, windowPrompt(context.locale), context.locale)
          await page.waitFor(`Boolean(${chatNode(reply)})`, 30_000)
        }
        for (let step = 0; step < 3; step += 1) {
          if (await page.eval(`(${trigger})?.dataset.view === 'recent'`)) break
          assert.equal(typeof await page.click(trigger), 'object', 'Could not switch Workspace Files to recent view')
        }
        await page.waitFor(`Boolean(${result})`)
        assert.equal(typeof await page.click(result), 'object', 'Could not open the Markdown preview')
        await pointerAway(page)
        await page.eval('document.activeElement?.blur?.()')
        const witness = await page.waitFor(`(() => {
          const browser = ${section}
          const button = ${trigger}
          const tree = browser?.querySelector('[role="tree"]')
          const count = button?.querySelector('.left-workspace-files__count')?.innerText.trim()
          const previewHeading = [...document.querySelectorAll('h1')].find(el => el.innerText === ${JSON.stringify(checklistHeading(context.locale))})
          if (!browser || !tree || button?.dataset.view !== 'recent' || count !== '4' || !previewHeading) return false
          const rows = [...tree.querySelectorAll('.dsh-left-files__row')].map(el => ({
            path: el.dataset.path,
            type: el.dataset.type,
            readOnly: el.hasAttribute('data-read-only'),
            activity: el.querySelector('.dsh-left-files__activity')?.dataset.activity ?? null,
          }))
          const expected = [
            { path: 'design', type: 'directory', readOnly: true, activity: null },
            { path: 'design/release-colors.css', type: 'file', readOnly: true, activity: 'read' },
            { path: 'docs', type: 'directory', readOnly: false, activity: null },
            { path: 'docs/contributing.md', type: 'file', readOnly: true, activity: 'read' },
            { path: 'docs/release-checklist.md', type: 'file', readOnly: false, activity: 'both' },
            { path: 'README.md', type: 'file', readOnly: true, activity: 'read' },
          ]
          if (JSON.stringify(rows) !== JSON.stringify(expected)) return false
          return { count, view: button.dataset.view, rows, previewHeading: previewHeading.innerText }
        })()`, 30_000)
        return windowTarget(witness)
      },
    },
  ],
}

export default pilot
