import { createContext, useContext } from 'react'
import type { Data } from '../services/api'
export type Kind = 'Post' | 'Reel' | 'Story' | 'Live'
export const AppContext = createContext<{
  me: Data
  create: (k: Kind, source?: number) => void
  theme: string
  toggle: () => void
}>({ me: {}, create: () => {}, theme: 'light', toggle: () => {} })
export const useApp = () => useContext(AppContext)
