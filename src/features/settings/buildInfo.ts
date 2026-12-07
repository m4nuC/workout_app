// App version / build identification without extra build config:
// version from package.json, build id = the hash of the entry bundle name
// (changes with every deploy), "dev" when running the dev server.
import pkg from '../../../package.json'

function buildId(): string {
  if (import.meta.env.DEV) return 'dev'
  const entry = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => s.src).find((s) => /\/assets\//.test(s))
  const m = entry ? /-([\w-]{6,})\.js$/.exec(entry) : null
  return m ? m[1] : 'unknown'
}

export const buildInfo = {
  version: (pkg as { version?: string }).version ?? '0.0.0',
  get build() {
    return buildId()
  },
  mode: import.meta.env.MODE,
}
