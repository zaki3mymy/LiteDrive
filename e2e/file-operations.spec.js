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
