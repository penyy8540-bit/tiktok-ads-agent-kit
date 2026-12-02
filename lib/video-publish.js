/**
 * TikTok Shop 视频发布：上传 → 发布可购物视频。
 *
 * 实测确认：
 *  - 上传：POST /api/products/upload_files（shop 级，body: file_data base64 + file_name）
 *          限制：mp4 ≤ 20MB，宽高比 9:16 ~ 16:9
 *  - 发布：POST /affiliate_creator/202607/videos（应用级，不带 shop_cipher）
 *          body: { video_info: { file_id, title }, product_link_info: { product_id, title } }
 */
import fs from 'node:fs'
import path from 'node:path'

export const MAX_VIDEO_BYTES = 20 * 1024 * 1024
const UPLOAD_PATH = '/api/products/upload_files'
const PUBLISH_PATH = '/affiliate_creator/202607/videos'

/** 读取视频并做基础校验（大小、扩展名） */
export function prepareVideoFile(filePath) {
  const resolved = path.resolve(String(filePath || ''))
  if (!fs.existsSync(resolved)) throw new Error(`找不到视频文件：${resolved}`)
  const stat = fs.statSync(resolved)
  if (!stat.isFile()) throw new Error('路径不是文件')
  if (stat.size > MAX_VIDEO_BYTES) {
    throw new Error(`视频过大：${(stat.size / 1024 / 1024).toFixed(1)}MB（上限 20MB）`)
  }
  const ext = path.extname(resolved).toLowerCase()
  if (!['.mp4', '.mov', '.m4v'].includes(ext)) throw new Error(`不支持的格式：${ext}（建议 mp4）`)
  return { filePath: resolved, fileName: path.basename(resolved), size: stat.size }
}

/** 上传视频，返回 file_id */
export async function uploadVideo(service, shop, filePath, { log = () => {} } = {}) {
  const prepared = prepareVideoFile(filePath)
  const base64 = fs.readFileSync(prepared.filePath).toString('base64')
  log(`上传视频 ${prepared.fileName}（${(prepared.size / 1024 / 1024).toFixed(1)}MB）`)
  const response = await service.request(shop, UPLOAD_PATH, {
    method: 'POST',
    body: { file_data: base64, file_name: prepared.fileName },
    tokenInQuery: true,
  })
  const data = response?.data || {}
  const fileId = data.file_id || data.file_url || data.id || ''
  if (!fileId) throw new Error('上传接口没有返回 file_id：' + JSON.stringify(data).slice(0, 200))
  return { fileId: String(fileId), ...prepared }
}

/** 发布可购物视频，返回 video_id（可能为空，官方异步处理） */
export async function publishVideo(service, shop, { fileId, title, productId, productTitle = '' }) {
  if (!fileId) throw new Error('缺少 file_id')
  if (!title) throw new Error('缺少视频标题')
  const body = {
    video_info: { file_id: String(fileId), title: String(title).slice(0, 2200) },
    product_link_info: { product_id: String(productId || ''), title: String(productTitle || title).slice(0, 2200) },
  }
  const response = await service.request(shop, PUBLISH_PATH, { method: 'POST', body, shopScoped: false })
  const data = response?.data || {}
  const videoId = data.video_id || data.video?.id || data.id || ''
  return { videoId: String(videoId), raw: data }
}

/**
 * 执行一个定时任务：上传 + 发布（dryRun 时只上传、不发布）。
 * 返回 { status, videoId, fileId, note }
 */
export async function runVideoTask(service, shop, task, { log = () => {} } = {}) {
  const uploaded = await uploadVideo(service, shop, task.filePath, { log })
  if (task.dryRun) {
    return { status: 'simulated', fileId: uploaded.fileId, videoId: '', note: '演练模式：只上传不发布' }
  }
  const published = await publishVideo(service, shop, {
    fileId: uploaded.fileId,
    title: task.title,
    productId: task.productId,
    productTitle: task.productTitle,
  })
  return { status: 'published', fileId: uploaded.fileId, videoId: published.videoId, note: '' }
}
