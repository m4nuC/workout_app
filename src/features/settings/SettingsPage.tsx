import { useLiveQuery } from 'dexie-react-hooks'
import { Download, FileJson, Upload } from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { db } from '../../db/db'
import { setKv } from '../../db/kv'
import { Button, Card, Page, Switch } from '../../ui'
import { AccountSection } from './AccountSection'
import { buildExport, buildSetLogsCsv, downloadText, importExport, ImportError, parseExport, type ImportResult } from './backup'
import { buildInfo } from './buildInfo'

export default function SettingsPage() {
  return (
    <Page title="Settings">
      <div className="flex flex-col gap-4">
        <AccountSection />
        <PreferencesSection />
        <DataSection />
        <AboutSection />
      </div>
    </Page>
  )
}

/**
 * Sound cues on/off. Stored in kv `sound` (default on); mirrored to the
 * foundation's typed key `soundEnabled` so either key can be read by the player.
 */
function useSoundSetting(): [boolean, (on: boolean) => Promise<void>] {
  const value = useLiveQuery(async () => {
    const sound = (await db.kv.get('sound'))?.value
    if (typeof sound === 'boolean') return sound
    const legacy = (await db.kv.get('soundEnabled'))?.value
    return typeof legacy === 'boolean' ? legacy : true
  }, [])
  const set = async (on: boolean) => {
    await setKv('sound', on)
    await setKv('soundEnabled', on)
  }
  return [value ?? true, set]
}

function PreferencesSection() {
  const [sound, setSound] = useSoundSetting()
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">Preferences</h2>
      <Switch checked={sound} onChange={(on) => void setSound(on)} label="Sound cues (3-2-1 beeps)" />
      <p className="text-sm text-muted">Beeps before automatic transitions and at the end of rests.</p>
    </Card>
  )
}

const stamp = () => new Date().toISOString().slice(0, 10)

function DataSection() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function exportJson() {
    const data = await buildExport()
    downloadText(`workout-export-${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json')
  }

  async function exportCsv() {
    downloadText(`workout-set-logs-${stamp()}.csv`, await buildSetLogsCsv(), 'text/csv')
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setMessage(null)
    try {
      const result: ImportResult = await importExport(parseExport(await file.text()))
      const changed = result.added + result.updated
      setMessage({
        kind: 'ok',
        text: changed
          ? `Imported ${result.added} new and ${result.updated} updated item${changed === 1 ? '' : 's'}${result.skipped ? `; ${result.skipped} already up to date` : ''}.`
          : `Nothing to import: all ${result.skipped} item${result.skipped === 1 ? ' is' : 's are'} already up to date.`,
      })
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof ImportError ? err.message : `Import failed: ${err instanceof Error ? err.message : String(err)}` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">Data</h2>
      <p className="text-sm text-muted">Export everything as one JSON file (backup), or your set logs as CSV for a spreadsheet. Photos and videos are not included.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="secondary" icon={<FileJson size={18} />} onClick={() => void exportJson()}>
          Export JSON
        </Button>
        <Button variant="secondary" icon={<Download size={18} />} onClick={() => void exportCsv()}>
          Export set logs (CSV)
        </Button>
      </div>
      <Button variant="secondary" icon={<Upload size={18} />} onClick={() => fileRef.current?.click()} disabled={busy}>
        {busy ? 'Importing…' : 'Import JSON'}
      </Button>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" data-testid="import-file" onChange={(e) => void onFile(e)} />
      <p className="text-sm text-muted">Import merges by id: an item replaces yours only if it was changed more recently.</p>
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'text-danger' : 'text-ok'}>
          {message.text}
        </p>
      )}
    </Card>
  )
}

function AboutSection() {
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">About</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">App</dt>
        <dd>Workout {buildInfo.version}</dd>
        <dt className="text-muted">Build</dt>
        <dd className="min-w-0 truncate" data-testid="build-id">
          {buildInfo.build}
        </dd>
        <dt className="text-muted">Mode</dt>
        <dd>{buildInfo.mode}</dd>
      </dl>
    </Card>
  )
}
