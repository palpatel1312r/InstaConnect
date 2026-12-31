import multer from 'multer'
import sharp from 'sharp'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Readable } from 'node:stream'
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import type { RequestHandler } from 'express'
import { env, setting } from '../config/db.js'
import { ensure } from '../middleware/core.js'
import { canRead } from './access.js'
import { driveEnabled, driveUpload, driveStream, driveRead } from './gdrive.js'
const exec = promisify(execFile)
const dest = resolve('uploads')
const bucket = env.S3_BUCKET
const s3 = bucket
  ? new S3Client({
      endpoint: env.S3_ENDPOINT || undefined,
      region: env.S3_REGION,
      forcePathStyle: !!env.S3_ENDPOINT,
    })
  : null
const types: Record<string, string> = {
  webp: 'image/webp',
  mp4: 'video/mp4',
  m4a: 'audio/mp4',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
}
const type = (name: string) => types[name.split('.').pop()!]
export async function store(name: string, body: Buffer) {
  if (driveEnabled) await driveUpload(name, body, type(name) || 'application/octet-stream')
  else if (s3)
    await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: name, Body: body, ContentType: type(name) }),
    )
  else {
    await mkdir(dest, { recursive: true })
    await writeFile(join(dest, name), body)
  }
}
export const upload =
  (max = 1): RequestHandler =>
  async (req, res, next) => {
    if (req.is('multipart/form-data')) ensure((await setting('uploads')) === 'on', 403, 'Uploads paused')
    const dir = await mkdtemp(join(tmpdir(), 'insta-'))
    res.on('close', () => {
      void rm(dir, { recursive: true, force: true })
    })
    multer({
      dest: dir,
      limits: { fileSize: 48 * 1024 * 1024, files: max, fields: 24, fieldSize: 16000 },
    }).array('files', max)(req, res, next)
  }
export async function photo(path: string, size = 1600) {
  const img = sharp(path, { limitInputPixels: 36e6 })
  const meta = await img.metadata().catch(() => null)
  ensure(
    meta && ['jpeg', 'png', 'webp', 'avif', 'heif'].includes(meta.format!),
    400,
    'Use JPEG, PNG or WebP',
  )
  const name = randomUUID() + '.webp'
  const data = await img
    .rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer()
  await store(name, data)
  return name
}
let busy = 0
export async function processFile(
  f: Express.Multer.File,
  mode: 'avatar' | 'reel' | 'post' | 'story' | 'chat',
) {
  ensure(f, 400, 'Choose media')
  if (f.mimetype.startsWith('image/')) {
    ensure(mode !== 'reel', 400, 'Reels require video')
    return { file: await photo(f.path, mode === 'avatar' ? 450 : 1600), poster: null, hls: false }
  }
  const audio = mode === 'chat' && f.mimetype.startsWith('audio/')
  ensure(mode !== 'avatar' && (audio || f.mimetype.startsWith('video/')), 400, 'Unsupported media')
  ensure(busy < 3, 503, 'Video processing busy. Please retry.')
  busy++
  try {
    const input = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm', '-i', f.path]
    const probe = await exec(
      env.FFPROBE || 'ffprobe',
      ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', ...input],
      { timeout: 12000 },
    )
    const info = JSON.parse(probe.stdout)
    const video = info.streams.find((s: any) => s.codec_type === 'video')
    ensure(audio || (video && video.width * video.height <= 9000000), 400, 'Invalid video dimensions')
    const max = mode === 'story' ? 60 : mode === 'reel' ? 180 : 300
    ensure(!info.format.duration || Number(info.format.duration) <= max + 0.5, 400, 'Media too long')
    const base = randomUUID(),
      file = base + (audio ? '.m4a' : '.mp4'),
      poster = audio ? null : base + '.webp'
    const ff = (args: string[]) =>
      exec(env.FFMPEG || 'ffmpeg', ['-nostdin', '-loglevel', 'error', '-threads', '2', ...args], {
        cwd: f.destination,
        timeout: 150000,
      })
    await ff([
      ...input,
      '-t',
      String(max),
      '-map_metadata',
      '-1',
      ...(audio
        ? ['-vn']
        : [
            '-vf',
            "scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30",
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '24',
            '-threads',
            '2',
            '-g',
            '120',
            '-pix_fmt',
            'yuv420p',
          ]),
      '-c:a',
      'aac',
      '-movflags',
      '+faststart',
      file,
    ])
    const hls = mode === 'reel' && env.ENABLE_HLS === 'true'
    if (poster) await ff(['-i', file, '-frames:v', '1', poster])
    if (hls) {
      for (const variant of ['hi', 'lo']) {
        await ff([
          '-i',
          file,
          ...(variant === 'hi'
            ? ['-c', 'copy']
            : [
                '-vf',
                'scale=-2:480',
                '-c:v',
                'libx264',
                '-threads',
                '2',
                '-g',
                '120',
                '-sc_threshold',
                '0',
                '-b:v',
                '650k',
                '-c:a',
                'copy',
              ]),
          '-hls_time',
          '4',
          '-hls_list_size',
          '0',
          '-hls_segment_filename',
          base + '_' + variant + '%04d.ts',
          base + '_' + variant + '.m3u8',
        ])
      }
      await writeFile(
        join(f.destination, base + '_index.m3u8'),
        `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=850000\n${base}_lo.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=4800000\n${base}_hi.m3u8\n`,
      )
    }
    for (const name of await readdir(f.destination))
      if (name.startsWith(base)) await store(name, await readFile(join(f.destination, name)))
    return { file, poster, hls }
  } catch (e: any) {
    if (e.http) throw e
    ensure(false, 400, 'Cannot process media. Check the format and FFmpeg installation.')
  } finally {
    busy--
  }
}
export const media: RequestHandler = async (req, res) => {
  const file = String(req.params.file)
  ensure(
    /^[0-9a-f-]{36}(_[a-z0-9]+)?\.(webp|mp4|m4a|ts|m3u8)$/.test(file) &&
      (await canRead(req.uid, file, !!req.role)),
  )
  res.set({
    'Content-Type': type(file),
    'Cache-Control': 'private, max-age=86400, immutable',
    'Accept-Ranges': 'bytes',
  })
  const range = req.get('range')
  ensure(!range || /^bytes=\d+-\d*$/.test(range), 416)
  if (driveEnabled) {
    const d = await driveStream(file, range)
    if (d && d.body) {
      if (d.status === 206 && d.contentRange) res.status(206).set('Content-Range', d.contentRange)
      if (d.contentLength) res.set('Content-Length', d.contentLength)
      Readable.fromWeb(d.body as any).pipe(res)
      return
    }
    if (!s3) {
      res.status(404).end()
      return
    }
  }
  if (!s3) {
    res.sendFile(file, { root: dest, cacheControl: false })
    return
  }
  const o = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: file, Range: range }))
  if (o.ContentRange) res.status(206).set('Content-Range', o.ContentRange)
  res.set('Content-Length', String(o.ContentLength))
  ;(o.Body as NodeJS.ReadableStream).pipe(res)
}
export async function duplicate(file: string) {
  const next = randomUUID() + '.' + file.split('.').pop()
  let body: Buffer | null = null
  if (driveEnabled) body = await driveRead(file)
  if (!body) {
    body = s3
      ? Buffer.from(
          await (
            await s3.send(new GetObjectCommand({ Bucket: bucket, Key: file }))
          ).Body!.transformToByteArray(),
        )
      : await readFile(join(dest, file))
  }
  await store(next, body)
  return next
}
