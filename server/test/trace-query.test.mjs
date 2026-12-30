import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectScope } from 'vue'
import { useTraceQuery } from '../../src/composables/useTraceQuery.js'

function fixture(t) {
  const calls = []
  const scope = effectScope()
  t.after(() => scope.stop())
  const trace = scope.run(() => useTraceQuery((key, signal) => new Promise((resolve, reject) => {
    // 模拟已经离开网络层、即便被取消仍会完成的响应。
    calls.push({ key, signal, resolve, reject })
  })))
  return { ...trace, calls, scope }
}

test('重复回车只查一次，乱序旧结果不能覆盖新的追溯结果', async t => {
  const q = fixture(t)
  const old = q.load('A')
  q.load('A')
  assert.equal(q.calls.length, 1)
  const next = q.load('B')
  assert.equal(q.calls[0].signal.aborted, true)
  q.calls[1].resolve({ query: 'B' })
  await next
  q.calls[0].resolve({ query: 'A' })
  await old
  assert.equal(q.result.value.query, 'B')
  assert.equal(q.loading.value, false)
})

test('旧失败不能结束新请求，当前请求失败后可以重试', async t => {
  const q = fixture(t)
  const old = q.load('A')
  const next = q.load('B')
  q.calls[0].reject(new Error('已取消'))
  await old
  assert.equal(q.loading.value, true)
  assert.equal(q.failed.value, false)
  q.calls[1].reject(new Error('测试失败'))
  await next
  assert.equal(q.loading.value, false)
  assert.equal(q.failed.value, true)
  const retry = q.load('B')
  q.calls[2].resolve({ query: 'B' })
  await retry
  assert.equal(q.result.value.query, 'B')
  assert.equal(q.failed.value, false)
})

test('清空、关闭和离开页面都停止请求，迟到结果不重新展示', async t => {
  const q = fixture(t)
  for (const stop of [q.reset, () => q.scope.stop()]) {
    const pending = q.load('A')
    const call = q.calls.at(-1)
    stop()
    assert.equal(call.signal.aborted, true)
    call.resolve({ query: 'A' })
    await pending
    assert.equal(q.loading.value, false)
    assert.equal(q.result.value, null)
    assert.equal(q.failed.value, false)
  }
})
