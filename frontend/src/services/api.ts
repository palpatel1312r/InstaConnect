import axios from 'axios'
import { QueryClient, useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { io } from 'socket.io-client'
import toast from 'react-hot-toast'
export type Data = Record<string, any>
export const api = axios.create({
  baseURL: '/api',
  headers: { 'X-InstaConnect': '1' },
  withCredentials: true,
})
export const cache = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: 60000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchIntervalInBackground: false,
    },
  },
})
export const socket = io({
  autoConnect: false,
  withCredentials: true,
  transports: ['polling'],
  reconnectionDelay: 1000,
  reconnectionDelayMax: 3000,
})
let refreshing: Promise<any> | undefined
export function refresh() {
  const rotate = () => api.post('/auth/refresh')
  if (!refreshing)
    refreshing = (
      navigator.locks ? navigator.locks.request('instaconnect-session', rotate) : rotate()
    ).finally(() => {
      refreshing = undefined
    })
  return refreshing
}
api.interceptors.response.use(
  (r) => r,
  async (err) => {
    const cfg = err.config
    if (
      err.response?.status === 429 &&
      cfg &&
      cfg.method?.toLowerCase() === 'get' &&
      !cfg._retried429
    ) {
      cfg._retried429 = true
      const retryAfter = Number(err.response.headers?.['retry-after'])
      const delay = Number.isFinite(retryAfter)
        ? Math.min(5000, Math.max(500, retryAfter * 1000))
        : 1500
      await new Promise((r) => setTimeout(r, delay))
      return api.request(cfg)
    }
    if (
      err.response?.status === 401 &&
      cfg &&
      !cfg.retried &&
      !['/auth/login', '/auth/refresh', '/auth/google'].includes(cfg.url)
    ) {
      cfg.retried = true
      try {
        await refresh()
      } catch {
        cache.setQueryData(['/auth/me'], null)
        throw err
      }
      return api.request(cfg)
    }
    return Promise.reject(err)
  },
)
export const message = (err: any) => err?.response?.data?.error || err?.message || 'Please try again'
export const media = (file: string) => '/api/media/' + file
export const profile = (u: Data) => '/u/' + u.username
export const get = async (url: string) => (await api.get(url)).data
export const useData = <T = Data[]>(url: string, enabled = true, ms?: number) =>
  useQuery<T>({ queryKey: [url], queryFn: () => get(url), enabled, refetchInterval: ms })
export function useList(path: string) {
  return useInfiniteQuery<Data[]>({
    queryKey: [path],
    queryFn: ({ pageParam }) => get(path + (path.includes('?') ? '&' : '?') + 'offset=' + pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === 12 ? all.length * 12 : undefined),
  })
}
export function invalidate(...parts: string[]) {
  return cache.invalidateQueries({
    predicate: (q) => parts.some((p) => String(q.queryKey[0]).startsWith(p)),
  })
}
export async function mutate(url: string, data: any = {}, method = 'POST', note?: string): Promise<any> {
  try {
    const r = await api.request({ url, data, method })
    if (note) toast.success(note)
    const prefix = '/' + url.split('/')[1]
    if (url.startsWith('/auth/resend') || url.startsWith('/auth/delete/')) {
      // No cache invalidation needed for OTP/verification emails
    } else if (url.startsWith('/auth/')) {
      void invalidate('/auth/me', '/auth/sessions')
    } else if (url.startsWith('/users/settings')) {
      void invalidate('/users/settings', '/auth/me')
    } else if (url.startsWith('/users/avatar') || url.startsWith('/users/profile')) {
      void invalidate('/users', '/auth/me')
    } else if (prefix === '/users') {
      void invalidate('/users')
    } else if (prefix === '/posts' || prefix === '/reels') {
      void invalidate(prefix)
    } else {
      void invalidate(prefix)
    }
    return r.data
  } catch (e) {
    toast.error(message(e))
    return null
  }
}
export function age(time: string) {
  const t = Math.max(0, (Date.now() - Date.parse(time)) / 1000)
  return t < 60
    ? 'now'
    : t < 3600
      ? Math.floor(t / 60) + 'm'
      : t < 86400
        ? Math.floor(t / 3600) + 'h'
        : t < 604800
          ? Math.floor(t / 86400) + 'd'
          : new Date(time).toLocaleDateString()
}
export function confirmDelete() {
  return window.confirm('Delete this item?')
}
export async function report(kind: string, target_id: number) {
  const reason = prompt('Why are you reporting this ' + kind + '?')
  if (reason) await mutate('/reports', { kind, target_id, reason }, 'POST', 'Report received')
}
export async function copy(path: string) {
  const link = location.origin + path
  try {
    await navigator.clipboard.writeText(link)
    toast.success('Link copied')
  } catch {
    prompt('Copy this link', link)
  }
}
