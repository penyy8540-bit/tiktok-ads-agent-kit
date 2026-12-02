import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openVideoStore, zonedTimeToEpoch, tzOffsetMinutes } from '../lib/video-tasks.js'
import { prepareVideoFile } from '../lib/video-publish.js'

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'video-test-'))

test('zonedTimeToEpoch converts wall time in a timezone to epoch', () => {
  // 伦敦 2026-12-03 10:30 = UTC 10:30（冬令时）
  const london = zonedTimeToEpoch('2026-12-03', '10:30', 'Europe/London')
  assert.equal(new Date(london).toISOString(), '2026-12-03T10:30:00.000Z')

  // 上海 2026-12-03 10:30 = UTC 02:30
  const shanghai = zonedTimeToEpoch('2026-12-03', '10:30', 'Asia/Shanghai')
  assert.equal(new Date(shanghai).toISOString(), '2026-12-03T02:30:00.000Z')

  // 英国夏令时（7 月）要差 1 小时：10:30 本地 = 09:30 UTC
  const summer = zonedTimeToEpoch('2026-07-01', '10:30', 'Europe/London')
  assert.equal(new Date(summer).toISOString(), '2026-07-01T09:30:00.000Z')
})

test('tzOffsetMinutes reflects daylight saving changes', () => {
  const winter = tzOffsetMinutes('Europe/London', new Date('2026-01-15T00:00:00Z'))
  const summer = tzOffsetMinutes('Europe/London', new Date('2026-07-15T00:00:00Z'))
  assert.equal(winter, 0)
  assert.equal(summer, 60)
})

test('video task store handles queue lifecycle', () => {
  const dir = tmpDir()
  const store = openVideoStore(dir)
  const scheduledAt = Date.now() + 60_000

  const task = store.createTask({ title: 'promo A', productId: 'p1', filePath: 'D:/v/a.mp4', fileName: 'a.mp4', scheduledAt, dryRun: true })
  assert.equal(task.status, 'pending')
  assert.equal(task.dryRun, true)
  assert.equal(store.listTasks().length, 1)

  // 未到点不应被调度
  assert.equal(store.dueTask(), null)
  // 到点后可取出
  assert.equal(store.dueTask(scheduledAt + 1).id, task.id)

  store.markRunning(task.id)
  assert.equal(store.getTask(task.id).status, 'running')
  assert.equal(store.getTask(task.id).attempts, 1)

  store.markPublished(task.id, { fileId: 'f-1', videoId: 'v-1' })
  const published = store.getTask(task.id)
  assert.equal(published.status, 'published')
  assert.equal(published.videoId, 'v-1')

  // 失败 → 取消 → 重排
  const second = store.createTask({ title: 'promo B', filePath: 'D:/v/b.mp4', scheduledAt: Date.now() - 1000 })
  store.markFailed(second.id, 'upload failed')
  assert.equal(store.getTask(second.id).status, 'failed')
  assert.match(store.getTask(second.id).error, /upload failed/)
  store.resetTask(second.id)
  assert.equal(store.getTask(second.id).status, 'pending')
  store.cancelTask(second.id)
  assert.equal(store.getTask(second.id).status, 'cancelled')
  store.close()
})

test('prepareVideoFile validates size and extension', () => {
  const dir = tmpDir()
  const good = path.join(dir, 'ok.mp4')
  fs.writeFileSync(good, Buffer.alloc(1024))
  const prepared = prepareVideoFile(good)
  assert.equal(prepared.fileName, 'ok.mp4')
  assert.equal(prepared.size, 1024)

  const wrongExt = path.join(dir, 'bad.avi')
  fs.writeFileSync(wrongExt, Buffer.alloc(16))
  assert.throws(() => prepareVideoFile(wrongExt), /不支持的格式/)

  assert.throws(() => prepareVideoFile(path.join(dir, 'missing.mp4')), /找不到视频文件/)
})
