import { getStore } from '@netlify/blobs'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { members, categories } from '../shared'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type StoredItem = {
  id: string
  title: string
  owner: string
  category: string
  note: string
  photo: string
  version: number
  created: number
  cents: number | null
}
type StoredVote = {
  id: string
  item: string
  member: string
  choice: number
}
type StoreState = {
  items: StoredItem[]
  votes: StoredVote[]
}

const STORE_NAME = 'nye-party-2027'
const STATE_KEY = 'party_state_v1'
const LOCAL_DIR = path.join(process.cwd(), '.local-data')
const SEED_DIR = path.join(process.cwd(), 'seed')

const fail = (message: string, status = 400) =>
  Response.json({ message }, { status, headers: { 'Cache-Control': 'no-store' } })

function useNetlifyBlobs() {
  return Boolean(process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT)
}

function getBlobStore() {
  return getStore({ name: STORE_NAME, consistency: 'strong' })
}

async function readSeedState(): Promise<StoreState> {
  try {
    const raw = await fs.readFile(path.join(SEED_DIR, 'data.json'), 'utf-8')
    const parsed = JSON.parse(raw) as StoreState
    return {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      votes: Array.isArray(parsed.votes) ? parsed.votes : [],
    }
  } catch {
    return { items: [], votes: [] }
  }
}

async function loadState(): Promise<StoreState> {
  if (useNetlifyBlobs()) {
    const store = getBlobStore()
    const data = (await store.get(STATE_KEY, { type: 'json' })) as StoreState | null
    if (data && Array.isArray(data.items)) {
      return { items: data.items, votes: Array.isArray(data.votes) ? data.votes : [] }
    }
    const seed = await readSeedState()
    await store.setJSON(STATE_KEY, seed)
    return seed
  }
  await fs.mkdir(LOCAL_DIR, { recursive: true })
  const file = path.join(LOCAL_DIR, 'state.json')
  try {
    const raw = await fs.readFile(file, 'utf-8')
    const parsed = JSON.parse(raw) as StoreState
    return { items: parsed.items || [], votes: parsed.votes || [] }
  } catch {
    const seed = await readSeedState()
    await fs.writeFile(file, JSON.stringify(seed, null, 2), 'utf-8')
    return seed
  }
}

async function saveState(state: StoreState): Promise<void> {
  if (useNetlifyBlobs()) {
    await getBlobStore().setJSON(STATE_KEY, state)
    return
  }
  await fs.mkdir(LOCAL_DIR, { recursive: true })
  await fs.writeFile(path.join(LOCAL_DIR, 'state.json'), JSON.stringify(state, null, 2), 'utf-8')
}

async function getPhoto(key: string): Promise<ArrayBuffer | null> {
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(key)) return null
  if (useNetlifyBlobs()) {
    const buf = await getBlobStore().get(`photo:${key}`, { type: 'arrayBuffer' })
    if (buf) return buf
  } else {
    try {
      const b = await fs.readFile(path.join(LOCAL_DIR, 'photos', `${key}.jpg`))
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
    } catch {}
  }
  // Fallback to migrated seed photo
  try {
    const b = await fs.readFile(path.join(SEED_DIR, 'photos', `${key}.jpg`))
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
  } catch {
    return null
  }
}

async function putPhoto(key: string, buf: ArrayBuffer): Promise<void> {
  if (useNetlifyBlobs()) {
    await getBlobStore().set(`photo:${key}`, buf)
    return
  }
  const dir = path.join(LOCAL_DIR, 'photos')
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, `${key}.jpg`), Buffer.from(buf))
}

async function deletePhoto(key: string): Promise<void> {
  if (!key) return
  if (useNetlifyBlobs()) {
    await getBlobStore().delete(`photo:${key}`).catch(() => {})
    return
  }
  await fs.unlink(path.join(LOCAL_DIR, 'photos', `${key}.jpg`)).catch(() => {})
}

export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get('photo')
  if (key) {
    const image = await getPhoto(key)
    return image
      ? new Response(image, {
          headers: {
            'Content-Type': 'image/jpeg',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        })
      : fail('图片不存在', 404)
  }
  const state = await loadState()
  const items = [...state.items].sort((a, b) => (b.created || 0) - (a.created || 0))
  return Response.json(
    { items, votes: state.votes },
    { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
  )
}

export async function POST(req: Request) {
  if (req.headers.get('X-Party') !== '8') return fail('请重新打开页面')
  const data = await req.formData()
  const field = (name: string) => String(data.get(name) || '').trim()
  const member = field('member')
  const id = field('id')
  const action = field('action')
  if (!members.includes(member)) return fail('请先选昵称')

  const state = await loadState()

  if (action === 'vote') {
    const choice = Number(field('choice'))
    if (![1, 0, -1].includes(choice)) return fail('请重新投票')
    if (!state.items.some((it) => it.id === id)) return fail('事项不存在', 404)
    const voteId = id + member
    const idx = state.votes.findIndex((v) => v.id === voteId || (v.item === id && v.member === member))
    if (idx >= 0) {
      state.votes[idx] = { id: voteId, item: id, member, choice }
    } else {
      state.votes.push({ id: voteId, item: id, member, choice })
    }
    await saveState(state)
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const version = Number(field('version'))
  const oldIdx = id ? state.items.findIndex((it) => it.id === id) : -1
  const old = oldIdx >= 0 ? state.items[oldIdx] : null
  const conflict = () => fail('这条已被修改，请关闭后重新打开。', 409)
  if (id && (!old || old.version !== version)) return conflict()

  let cents: number | null = old?.cents ?? null
  if (data.has('amount')) {
    const amount = field('amount').replace('。', '.').replace('．', '.')
    if (amount && !/^\d{1,8}(?:\.\d{1,2})?$/.test(amount)) {
      return fail('金额请填非负数字，最多两位小数')
    }
    const [whole, decimal = ''] = amount.split('.')
    cents = amount ? Number(whole) * 100 + Number(decimal.padEnd(2, '0')) : null
  }

  if (action === 'expense') {
    if (!id || !old || !data.has('amount')) return fail('请选择事项并填写金额')
    state.items[oldIdx] = { ...old, cents, version: old.version + 1 }
    await saveState(state)
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  }

  let photo = old?.photo || ''
  if (action === 'delete' && id && old) {
    state.items.splice(oldIdx, 1)
    state.votes = state.votes.filter((v) => v.item !== id)
    await saveState(state)
    if (old.photo) await deletePhoto(old.photo)
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const title = field('title')
  const owner = field('owner')
  const note = field('note')
  const category = field('category')
  if (!members.includes(owner) || !categories.includes(category) || !title || title.length > 60 || note.length > 800) {
    return fail('请检查事项、负责人和备注')
  }
  if (field('remove')) photo = ''

  const file = data.get('file')
  if (file instanceof File && file.size) {
    if (file.size > 3000000 || file.type !== 'image/jpeg') return fail('请换一张较小的照片')
    photo = crypto.randomUUID()
    await putPhoto(photo, await file.arrayBuffer())
  }

  if (id && old) {
    state.items[oldIdx] = {
      ...old,
      title,
      owner,
      category,
      note,
      photo,
      cents,
      version: old.version + 1,
    }
  } else {
    state.items.unshift({
      id: crypto.randomUUID(),
      title,
      owner,
      category,
      note,
      photo,
      cents,
      version: 1,
      created: Date.now(),
    })
  }

  await saveState(state)
  if (old?.photo && old.photo !== photo) await deletePhoto(old.photo)
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
