import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { compareDocuments, regularSources, runSourceBatch, selectedSources, summarizeResults, syncSources } from '../services/syncSources.js'

test('每轮同步包含开票明细，手动选择其中一张也会同步另一张', () => {
  assert.deepEqual(regularSources.map(item => item.key),
    ['billed_unpaid', 'shipped_uninvoiced', 'customer_platform_unpaid', 'customer_invoice'])
  for (const key of ['customer_invoice', 'billed_unpaid']) {
    assert.deepEqual(selectedSources(key).map(item => item.kdocsName), ['未回款', '客户开票'])
  }
})

test('任一文件未更新时整对保留，重试会重新拉取两张', async () => {
  const pair = selectedSources('billed_unpaid')
  for (const stale of pair) {
    let request
    const results = await runSourceBatch({
      sources: [stale], dir: 'fixture', log() {},
      version: file => request && !file.endsWith(stale.file) ? 'new' : 'old',
      async pull(sources) { request = sources; return { ok: true } },
      async importFile() { assert.fail('不得导入半批数据') },
    })
    assert.deepEqual(request, pair)
    assert.deepEqual(results.map(r => r.status), ['failed', 'failed'])
    assert.ok(results.every(r => r.reason.includes('未取得新文件')))
  }
})

test('manual sync accepts only a known source or all five', () => {
  assert.equal(selectedSources('all').length, 5)
  assert.deepEqual(selectedSources('customer_recon').map((source) => source.key), ['customer_recon'])
  for (const value of ['__proto__', 'constructor', '--import', [], '', undefined]) {
    assert.deepEqual(selectedSources(value), [])
  }
})

test('document comparison distinguishes added, removed and modified documents', () => {
  const before = new Map([['unchanged', 'a'], ['old', 'b'], ['modified', 'c']])
  const after = new Map([['unchanged', 'a'], ['new', 'b'], ['modified', 'd']])
  assert.deepEqual(compareDocuments(before, after), { added: 1, removed: 1, modified: 1 })
})

test('a partial pull never imports the old workbook or reports a skipped table as updated', async () => {
  const dir = 'fixture'
  const versions = new Map(syncSources.map(({ file }) => [path.join(dir, file), 'old']))
  const imported = []
  const statements = []
  const results = await runSourceBatch({
    pool: { connect: async () => ({ query: sql => statements.push(sql), release() {} }) },
    dir,
    sources: syncSources,
    version: (file) => versions.get(file),
    log() {},
    async pull(sources) {
      for (const source of sources) {
        if (source.key !== 'customer_recon') versions.set(path.join(dir, source.file), 'new')
      }
      return { ok: true }
    },
    async importFile(source) {
      imported.push(source.key)
      if (source.key === 'customer_platform_unpaid') return { duplicateOf: '2026-12-10' }
      if (source.key === 'customer_invoice') throw Object.assign(new Error('dirty'), { code: 'SOURCE_DIRTY' })
      return { inserted: 10, metrics: { sourceAmount: 200, totalAmount: 200 } }
    },
  })
  assert.equal(imported.includes('customer_recon'), false)
  assert.deepEqual(statements, ['BEGIN', 'ROLLBACK'])
  assert.deepEqual(results.map((source) => source.status), ['skipped', 'updated', 'unchanged', 'skipped', 'failed'])
  assert.equal(results[0].totalAmount, undefined)
  assert.equal(results[1].totalAmount, 200)
  assert.equal(summarizeResults(results).retry, true)
  assert.equal(summarizeResults(results.slice(0, 4)).retry, false)
})
