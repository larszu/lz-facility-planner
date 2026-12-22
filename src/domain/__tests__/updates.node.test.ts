import { describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// ───────────────────────────────────────────────────────────────────────────
// Updates nur nach Zustimmung (#41).
//
// Gefahren werden der echte Dienst und der echte Ablauf gegen einen
// nachgebauten electron-updater und nachgebaute Systemdialoge — ohne Netz und
// ohne Electron. Gemessen wird die Reihenfolge: ohne Klick wird nichts geladen,
// ohne zweiten Klick nichts installiert.
// ───────────────────────────────────────────────────────────────────────────

const WURZEL = resolve(__dirname, '../../..')
const require = createRequire(import.meta.url)
const { createUpdates, releaseUrl } = require('../../../electron/updater.cjs')
const { updateAblauf, TEXTE } = require('../../../electron/updateAblauf.cjs')
const lies = (pfad: string): string => readFileSync(join(WURZEL, pfad), 'utf8')

interface Meldung { message: string; detail: string; buttons: string[] }
interface Wunsch {
  /** Knopf je Meldung, der Reihe nach; danach immer der letzte („Later"/„OK"). */
  klicks?: number[]
  version?: string
  fehler?: Error
  /** electron-updater liefert `null`: es hat gar nicht nachgesehen. */
  ohneErgebnis?: boolean
  ladefehler?: Error
  platform?: string
  portable?: boolean
  packaged?: boolean
  sprache?: 'en' | 'de'
}

function baue(w: Wunsch = {}) {
  const rufe: string[] = []
  const meldungen: Meldung[] = []
  const fortschritt: number[] = []
  const klicks = [...(w.klicks ?? [])]
  const updater = Object.assign(new EventEmitter(), {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    allowDowngrade: true,
    checkForUpdates: async () => {
      rufe.push('check')
      if (w.fehler) throw w.fehler
      if (w.ohneErgebnis) return null
      return { updateInfo: { version: w.version ?? '9.9.0', releaseDate: '2027-01-05T08:00:00Z', releaseNotes: '<ul><li>A &amp; B</li></ul>' } }
    },
    downloadUpdate: async () => {
      rufe.push('download')
      updater.emit('download-progress', { percent: 41.7 })
      if (w.ladefehler) throw w.ladefehler
      return []
    },
    quitAndInstall: () => { rufe.push('install') },
  })
  const updates = createUpdates({
    loadUpdater: () => updater,
    app: { isPackaged: w.packaged ?? true, getVersion: () => '0.2.2' },
    shell: { openExternal: async (url: string) => { rufe.push(url) } },
    platform: w.platform ?? 'win32',
    portable: w.portable ?? false,
    send: (e: object) => { void ablauf.ereignis(e) },
    watchdogMs: 5,
  })
  const ablauf = updateAblauf({
    updates,
    sprache: async () => w.sprache ?? 'en',
    fortschritt: (a: number) => { fortschritt.push(a) },
    zeige: async (o: Meldung) => {
      meldungen.push(o)
      return { response: klicks.shift() ?? o.buttons.length - 1 }
    },
  })
  return { ablauf, updater, rufe, meldungen, fortschritt }
}

const SEITE = 'https://github.com/larszu/lz-facility-planner/releases'

describe('Updates in drei Schritten', () => {
  it('prueft beim Start nur und laedt ohne Klick nichts', async () => {
    const { ablauf, updater, rufe, meldungen } = baue()
    await ablauf.pruefe(false)
    expect(rufe).toEqual(['check'])
    expect(meldungen).toHaveLength(1)
    expect(meldungen[0]).toMatchObject({ message: 'Version 9.9.0 is available', buttons: ['Download', 'Later'] })
    expect(meldungen[0].detail).toContain('• A & B')
    expect([updater.autoDownload, updater.autoInstallOnAppQuit, updater.allowDowngrade]).toEqual([false, false, false])
  })

  it('laedt nach dem ersten Klick und installiert erst nach dem zweiten', async () => {
    const nurLaden = baue({ klicks: [0] })
    await nurLaden.ablauf.pruefe(true)
    await vi.waitFor(() => expect(nurLaden.fortschritt).toContain(0.42))
    expect(nurLaden.rufe).toEqual(['check', 'download'])
    expect(nurLaden.fortschritt[nurLaden.fortschritt.length - 1]).toBe(-1)
    expect(nurLaden.meldungen[1]).toMatchObject({ message: 'Version 9.9.0 is ready', buttons: ['Install and restart', 'Later'] })

    // Spaeter noch einmal: die geladene Fassung wird nicht erneut geladen.
    await nurLaden.ablauf.pruefe(true)
    expect(nurLaden.rufe).toEqual(['check', 'download', 'check'])
    expect(nurLaden.meldungen[2].message).toBe('Version 9.9.0 is ready')

    const ganz = baue({ klicks: [0, 0] })
    await ganz.ablauf.pruefe(true)
    // Laeuft die App nach „Install and restart" weiter, sagt sie es.
    await vi.waitFor(() => expect(ganz.meldungen).toHaveLength(3))
    expect(ganz.rufe).toEqual(['check', 'download', 'install'])
    expect(ganz.meldungen[2].message).toBe('The update was not installed')
  })

  it.each([['darwin', false, 'Applications'], ['win32', true, 'portable']])(
    '%s (portable: %s) oeffnet nur die Release-Seite',
    async (platform, portable, wort) => {
      const { ablauf, rufe, meldungen } = baue({ platform, portable, klicks: [0] })
      await ablauf.pruefe(true)
      expect(meldungen[0].buttons).toEqual(['Open release page', 'Later'])
      expect(meldungen[0].detail).toContain(wort)
      expect(rufe).toEqual(['check', `${SEITE}/tag/v9.9.0`])
    },
  )
})

describe('Was schiefgeht, wird gesagt — aber nicht beim Start', () => {
  it.each([
    [{ fehler: new Error('net::ERR_INTERNET_DISCONNECTED') }, 'Keine Verbindung'],
    [{ fehler: new Error('Cannot find latest.yml') }, 'Die Prüfung hat nicht geklappt'],
    [{ ohneErgebnis: true }, 'Die Prüfung hat nicht geklappt'],
    [{ version: '0.2.2' }, 'Du bist auf dem neuesten Stand'],
    [{ version: '0.1.0' }, 'Du bist auf dem neuesten Stand'],
    [{ packaged: false }, 'Nach Updates sucht nur die installierte App.'],
  ] as [Wunsch, string][])('%o → %s', async (wunsch, text) => {
    const still = baue({ ...wunsch, sprache: 'de' })
    await still.ablauf.pruefe(false)
    expect(still.meldungen).toEqual([])
    const laut = baue({ ...wunsch, sprache: 'de' })
    await laut.ablauf.pruefe(true)
    expect(laut.meldungen.map((m) => m.message)).toEqual([text])
  })

  it('installiert keine Datei, deren SHA-512 abweicht', async () => {
    const { ablauf, rufe, meldungen } = baue({ klicks: [0], ladefehler: new Error('sha512 checksum mismatch') })
    await ablauf.pruefe(true)
    expect(rufe).toEqual(['check', 'download'])
    expect(meldungen[1].message).toBe('The update could not be loaded')
    expect(meldungen[1].detail).toContain('sha512 checksum mismatch')
  })

  it('baut die Adresse der Release-Seite selbst', () => {
    expect(releaseUrl('0.3.0')).toBe(`${SEITE}/tag/v0.3.0`)
    expect(releaseUrl('../../../boese')).toBe(`${SEITE}/latest`)
  })
})

describe('Texte und Verdrahtung', () => {
  it('hat jeden Satz in beiden Sprachen mit denselben Platzhaltern', () => {
    const platzhalter = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
    expect(Object.keys(TEXTE.de)).toEqual(Object.keys(TEXTE.en))
    for (const k of Object.keys(TEXTE.en)) expect(platzhalter(TEXTE.de[k]), k).toEqual(platzhalter(TEXTE.en[k]))
  })

  it('bleibt im Hauptprozess: kein IPC, kein Preload', () => {
    const main = lies('electron/main.cjs')
    expect(main).not.toMatch(/ipcMain|preload:/)
    // Derselbe Schluessel wie in der Oberflaeche.
    expect(lies('src/i18n/index.ts')).toContain("'facility-planner:sprache'")
    expect(main).toContain("localStorage.getItem('facility-planner:sprache')")
  })

  it('das Release traegt die Manifeste', () => {
    const pkg = JSON.parse(lies('package.json'))
    expect(pkg.dependencies['electron-updater']).toBeTruthy()
    expect(pkg.build.publish[0].repo).toBe('lz-facility-planner')
    const release = lies('.github/workflows/release.yml')
    expect(release).toContain('node scripts/release-manifest.mjs release')
    expect(release).toContain('artifacts/**/latest*.yml')
  })

  it('ein Manifest, das nicht zu den Dateien passt, haelt das Release an', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'fp-manifest-'))
    try {
      const inhalt = Buffer.from('Installer')
      const sha = createHash('sha512').update(inhalt).digest('base64')
      // Als Befehl gefahren, genau wie in `release.yml`.
      const pruefe = (version = '0.3.0', name = 'latest.yml'): string => {
        const r = spawnSync(process.execPath, [join(WURZEL, 'scripts/release-manifest.mjs'), ordner, version, name], { encoding: 'utf8' })
        expect(r.status === 0).toBe(r.stderr === '')
        return r.stderr
      }
      const schreibe = (sha512: string, url = 'Setup.exe') => writeFileSync(join(ordner, 'latest.yml'),
        `version: 0.3.0\nfiles:\n  - url: ${url}\n    sha512: ${sha512}\n    size: ${inhalt.length}\nreleaseDate: '2027-01-05T08:00:00.000Z'\n`)
      writeFileSync(join(ordner, 'Setup.exe'), inhalt)
      schreibe(sha)
      expect(pruefe()).toBe('')
      expect(pruefe('0.4.0')).toMatch(/nennt Version/)
      expect(pruefe('0.3.0', 'latest-mac.yml')).toMatch(/fehlt/)
      schreibe(createHash('sha512').update('anders').digest('base64'))
      expect(pruefe()).toMatch(/SHA-512/)
      schreibe(sha, 'Fehlt.exe')
      expect(pruefe()).toMatch(/Fehlt\.exe fehlt/)
    } finally {
      rmSync(ordner, { recursive: true, force: true })
    }
  })
})
