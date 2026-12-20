import type { AdventureSaveV1, IMiningAdventureEngine } from '../types/contracts'

const KEY = 'rift-quarry.adventure.v1'
type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Even accessing the localStorage getter can throw in a private WebView.
export class SaveStorage {
  constructor(private readonly store?: KeyValue) {}
  load(engine: IMiningAdventureEngine): AdventureSaveV1 {
    let raw: string | null = null
    try {
      raw = (this.store ?? window.localStorage).getItem(KEY)
    } catch {
      /* session only */
    }
    return engine.hydrate(raw)
  }
  save(engine: IMiningAdventureEngine) {
    try {
      ;(this.store ?? window.localStorage).setItem(KEY, engine.serialize())
      return true
    } catch {
      return false
    }
  }
  reset(engine: IMiningAdventureEngine) {
    engine.resetProgress()
    try {
      ;(this.store ?? window.localStorage).removeItem(KEY)
      return true
    } catch {
      return this.save(engine)
    }
  }
}
