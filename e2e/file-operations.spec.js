import { readFile } from 'node:fs/promises'

import { test as base, expect } from '@playwright/test'

import { FakeAws, TEST_USER } from './support/fake-aws.js'

const test = base.extend({
  aws: async ({ page }, use) => {
    const aws = new FakeAws()
    await aws.install(page)
    await use(aws)
    expect(aws.unexpectedRequests, '模擬していない通信が発生した').toEqual([])
  }
})

async function signIn(page, username = TEST_USER.username) {
  await page.goto('/')
  await page.locator('input[name="username"]').fill(username)
  await page.locator('input[name="password"]').fill(TEST_USER.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

function fileLink(page, name) {
  return page.getByRole('link', { name, exact: true })
}

async function openMenu(page, name) {
  const row = page.getByRole('row').filter({ has: fileLink(page, name) })
  await row.locator('.dropdown-trigger').click()
  return row
}

test('サインインすると、ファイル一覧の画面が表示される', async ({ page, aws }) => {
  aws.putObject('memo.txt', 'hello')

  await signIn(page)

  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(fileLink(page, 'memo.txt')).toBeVisible()
})

test('登録されていないユーザーではサインインできない', async ({ page, aws }) => {
  aws.putObject('memo.txt', 'hello')

  await signIn(page, 'unknown-user')

  await expect(page.getByText('Incorrect username or password.')).toBeVisible()
  await expect(fileLink(page, 'memo.txt')).toBeHidden()
})

test('今いる階層のファイルとフォルダだけが一覧に表示される', async ({ page, aws }) => {
  aws.putObject('root.txt', 'root')
  aws.putObject('docs/')
  aws.putObject('docs/資料 1.txt', 'child')

  await signIn(page)
  await expect(fileLink(page, 'root.txt')).toBeVisible()
  await expect(fileLink(page, '資料 1.txt')).toBeHidden()

  await fileLink(page, 'docs/').click()
  await expect(fileLink(page, '資料 1.txt')).toBeVisible()
  await expect(fileLink(page, 'root.txt')).toBeHidden()
})

test('アップロードしたファイルが保存され、一覧に表示される', async ({ page, aws }) => {
  const content = Buffer.from([0x00, 0xff, 0x10, 0x80])

  await signIn(page)
  await page.locator('.fixed-action-btn').hover()
  const fileChooserPromise = page.waitForEvent('filechooser')
  await page.getByText('file_upload', { exact: true }).click()
  const fileChooser = await fileChooserPromise
  await fileChooser.setFiles({
    name: '写真 1.bin',
    mimeType: 'application/octet-stream',
    buffer: content
  })

  await expect(page.getByText('ファイルをアップロードしました。')).toBeVisible()
  await expect(fileLink(page, '写真 1.bin')).toBeVisible()
  expect(aws.getObject('写真 1.bin')).toEqual(content)
})

test('ダウンロードしたファイルの名前と内容が、保存されているものと一致する', async ({
  page,
  aws
}) => {
  const content = Buffer.from([0x00, 0xff, 0x10, 0x80])
  aws.putObject('data.bin', content)

  await signIn(page)
  const row = await openMenu(page, 'data.bin')
  const downloadPromise = page.waitForEvent('download')
  await row.getByText('download', { exact: true }).last().click()
  const download = await downloadPromise

  expect(download.suggestedFilename()).toBe('data.bin')
  expect(await readFile(await download.path())).toEqual(content)
})

test('削除を確定すると、対象のファイルだけが削除される', async ({ page, aws }) => {
  aws.putObject('old.txt', 'old')
  aws.putObject('old.txt.bak', 'backup')
  aws.putObject('keep.txt', 'keep')

  await signIn(page)
  const row = await openMenu(page, 'old.txt')
  await row.getByText('delete', { exact: true }).last().click()
  await row.getByRole('button', { name: '削除' }).click()

  await expect(page.getByText('old.txt を削除しました。')).toBeVisible()
  await expect(fileLink(page, 'old.txt')).toBeHidden()
  await expect(fileLink(page, 'keep.txt')).toBeVisible()
  expect(aws.keys()).toEqual(['keep.txt', 'old.txt.bak'])
})

test('フォルダを削除すると、中のファイルも削除される', async ({ page, aws }) => {
  aws.putObject('docs/')
  aws.putObject('docs/資料 1.txt', 'child')
  aws.putObject('keep.txt', 'keep')

  await signIn(page)
  const row = await openMenu(page, 'docs/')
  await row.getByText('delete', { exact: true }).last().click()
  await row.getByRole('button', { name: '削除' }).click()

  await expect(page.getByText('docs/ を削除しました。')).toBeVisible()
  await expect(fileLink(page, 'docs/')).toBeHidden()
  await expect(fileLink(page, 'keep.txt')).toBeVisible()
  expect(aws.keys()).toEqual(['keep.txt'])
})

test('フォルダを作成すると、今いる階層に保存され、一覧に表示される', async ({ page, aws }) => {
  aws.putObject('docs/')

  await signIn(page)
  await fileLink(page, 'docs/').click()
  await expect(fileLink(page, 'docs/')).toBeHidden()
  await page.locator('.fixed-action-btn').hover()
  await page.getByText('create_new_folder', { exact: true }).click()
  await page.getByLabel('フォルダ名').fill('資料 2026')
  await page.getByRole('button', { name: 'Create!' }).click()

  await expect(page.getByText('フォルダを作成しました。')).toBeVisible()
  await expect(fileLink(page, '資料 2026/')).toBeVisible()
  expect(aws.keys()).toEqual(['docs/', 'docs/資料 2026/'])
})

test('共有リンクをコピーすると、ファイルを取得できる署名付きURLが得られる', async ({
  page,
  context,
  aws
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  aws.putObject('資料 1.txt', 'shared content')

  await signIn(page)
  const row = await openMenu(page, '資料 1.txt')
  await row.getByText('copy link').click()
  const linkInput = row.getByRole('textbox')
  await expect(linkInput).toHaveValue(/^https:/)
  await linkInput.click()
  await expect(page.getByText('Copied!')).toBeVisible()

  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(link).searchParams.get('X-Amz-Signature')).toBeTruthy()
  expect(await page.evaluate(async (url) => (await fetch(url)).text(), link)).toBe('shared content')
})

test('テキストファイルを開くと、内容がプレビューに表示される', async ({ page, aws }) => {
  aws.putObject('docs/')
  aws.putObject('docs/資料 1.txt', '1行目\n2行目')

  await signIn(page)
  await fileLink(page, 'docs/').click()
  await fileLink(page, '資料 1.txt').click()

  await expect(page.getByRole('textbox')).toHaveValue('1行目\n2行目')
})

test('画像ファイルを開くと、画像がプレビューに表示される', async ({ page, aws }) => {
  const onePixelPng =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  aws.putObject('photo.png', Buffer.from(onePixelPng, 'base64'))

  await signIn(page)
  await fileLink(page, 'photo.png').click()

  const image = page.getByRole('img')
  await expect(image).toBeVisible()
  await expect(image).toHaveJSProperty('naturalWidth', 1)
})
