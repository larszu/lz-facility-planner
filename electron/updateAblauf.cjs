// ───────────────────────────────────────────────────────────────────────────
// Der Update-Ablauf als Systemdialoge (#41).
//
// Pruefen, Laden, Installieren: drei Schritte, jeder mit eigener Zustimmung.
// Der Dienst dahinter steht in `updater.cjs`.
//
// WARUM SYSTEMDIALOGE und kein Fenster in der Oberflaeche: der Hauptprozess
// dieses Werkzeugs hat bewusst kein IPC und keinen Preload (CLAUDE.md). Ein
// Update ist Sache der Desktop-Huelle und nicht des Gebaeudes, es braucht
// deshalb auch keins.
//
// Texte stehen hier in beiden Sprachen, Englisch ist die Quelle. Das
// Woerterbuch unter `src/i18n/` liegt im Bundle des Renderers.
// ───────────────────────────────────────────────────────────────────────────
'use strict'

const TEXTE = {
  en: {
    menue: 'Check for updates…',
    hilfe: 'Help',
    verfuegbar: 'Version {version} is available',
    installiert: 'You have version {version}.',
    erschienen: 'Released on {date}.',
    mac: 'On the Mac the app cannot replace itself. Load the new version from the release page and drag it into your Applications folder. Your buildings and settings stay.',
    portable: 'The portable version cannot replace itself. Load the new file from the release page and start it instead of the old one. Your buildings and settings stay.',
    other: 'On this system the app cannot replace itself. Load the new version from the release page.',
    laden: 'Download',
    seite: 'Open release page',
    spaeter: 'Later',
    bereit: 'Version {version} is ready',
    bereitText: 'The app closes for the installation and opens again. Your buildings and settings stay.',
    neustart: 'Install and restart',
    ladenFehler: 'The update could not be loaded',
    ladenFehlerText: 'Your installed version is unchanged. You can load the installer from the release page.',
    installFehler: 'The update was not installed',
    installFehlerText: 'Your installed version keeps working. Load the installer from the release page and run it yourself.',
    aktuell: 'You are up to date',
    offline: 'No connection',
    offlineText: 'The app cannot reach GitHub right now. Everything else keeps working; check again later.',
    nurInstalliert: 'Updates are checked in the installed app only.',
    fehler: 'The check did not work',
    fehlerText: 'You can look for a newer version on the release page.',
    ok: 'OK',
  },
  de: {
    menue: 'Auf Updates prüfen…',
    hilfe: 'Hilfe',
    verfuegbar: 'Version {version} ist da',
    installiert: 'Du hast Version {version}.',
    erschienen: 'Erschienen am {date}.',
    mac: 'Auf dem Mac kann sich die App nicht selbst ersetzen. Lade die neue Version von der Release-Seite und ziehe sie in den Ordner Programme. Gebäude und Einstellungen bleiben.',
    portable: 'Die portable Fassung kann sich nicht selbst ersetzen. Lade die neue Datei von der Release-Seite und starte sie statt der alten. Gebäude und Einstellungen bleiben.',
    other: 'Auf diesem System kann sich die App nicht selbst ersetzen. Lade die neue Version von der Release-Seite.',
    laden: 'Herunterladen',
    seite: 'Release-Seite öffnen',
    spaeter: 'Später',
    bereit: 'Version {version} liegt bereit',
    bereitText: 'Zum Installieren schließt sich die App und öffnet sich danach wieder. Gebäude und Einstellungen bleiben.',
    neustart: 'Installieren und neu starten',
    ladenFehler: 'Das Update ließ sich nicht laden',
    ladenFehlerText: 'Deine installierte Version ist unverändert. Den Installer bekommst du auch auf der Release-Seite.',
    installFehler: 'Das Update wurde nicht installiert',
    installFehlerText: 'Deine installierte Version läuft weiter. Lade den Installer von der Release-Seite und starte ihn selbst.',
    aktuell: 'Du bist auf dem neuesten Stand',
    offline: 'Keine Verbindung',
    offlineText: 'Die App erreicht GitHub gerade nicht. Alles andere geht weiter; prüfe später noch einmal.',
    nurInstalliert: 'Nach Updates sucht nur die installierte App.',
    fehler: 'Die Prüfung hat nicht geklappt',
    fehlerText: 'Auf der Release-Seite siehst du, ob es eine neuere Version gibt.',
    ok: 'OK',
  },
}

const setze = (text, werte) => text.replace(/\{(\w+)\}/g, (_, k) => werte[k] ?? `{${k}}`)
const absaetze = (...teile) => teile.filter(Boolean).join('\n\n')

/**
 * @param {object} d
 * @param {ReturnType<typeof import('./updater.cjs').createUpdates>} d.updates
 * @param {(optionen: object) => Promise<{ response: number }>} d.zeige  Meldung am Fenster
 * @param {(anteil: number) => void} d.fortschritt  0…1 am Fenster-Symbol, -1 blendet aus
 * @param {() => Promise<'en' | 'de'>} d.sprache
 */
function updateAblauf({ updates, zeige, fortschritt, sprache }) {
  let laeuft = false

  /** Fragt mit genau einer Hauptaktion; `true` heisst: gewaehlt. */
  const frage = async (x, message, detail, aktion) => {
    const { response } = await zeige({
      type: 'info', message, detail, buttons: [aktion, x.spaeter], defaultId: 0, cancelId: 1, noLink: true,
    })
    return response === 0
  }
  const melde = (x, message, detail) => zeige({ type: 'info', message, detail, buttons: [x.ok], noLink: true })

  const bereit = async (x, version) => {
    if (await frage(x, setze(x.bereit, { version }), x.bereitText, x.neustart)) updates.install()
  }

  const ablauf = async (vonHand) => {
    const s = await sprache()
    const x = TEXTE[s]
    const r = await updates.check()
    const installiert = setze(x.installiert, { version: r.current })
    if (r.state !== 'available') {
      // Beim Start bleibt alles ausser einer neuen Version still.
      if (!vonHand) return
      if (r.state === 'current') await melde(x, x.aktuell, installiert)
      else if (r.state === 'offline') await melde(x, x.offline, x.offlineText)
      else if (r.state === 'unsupported') await melde(x, x.nurInstalliert, installiert)
      else if (await frage(x, x.fehler, absaetze(x.fehlerText, r.message), x.seite)) await updates.openRelease()
      return
    }
    const version = r.latest
    if (r.ready) return bereit(x, version)
    const datum = r.releaseDate && !Number.isNaN(Date.parse(r.releaseDate))
      ? setze(x.erschienen, { date: new Date(r.releaseDate).toLocaleDateString(s) }) : ''
    const ja = await frage(x, setze(x.verfuegbar, { version }),
      absaetze([datum, installiert].filter(Boolean).join(' '), r.notes, r.manual && x[r.manual]),
      r.manual ? x.seite : x.laden)
    if (!ja) return
    if (r.manual) {
      await updates.openRelease(version)
      return
    }
    fortschritt(0)
    const geladen = await updates.download()
    fortschritt(-1)
    if (geladen.ok) return bereit(x, version)
    if (await frage(x, x.ladenFehler, absaetze(x.ladenFehlerText, geladen.message), x.seite)) await updates.openRelease(version)
  }

  return {
    /** `vonHand`: aus dem Menue; dann kommt auch „aktuell" und „offline" als Meldung. */
    async pruefe(vonHand) {
      // Ein zweiter Klick, waehrend geladen wird oder ein Dialog offen ist, startet nichts neu.
      if (laeuft) return
      laeuft = true
      try {
        await ablauf(vonHand)
      } finally {
        laeuft = false
      }
    },
    /** Ereignisse aus `updater.cjs`. */
    async ereignis(e) {
      if (e.kind === 'progress') {
        fortschritt(e.percent / 100)
        return
      }
      const x = TEXTE[await sprache()]
      if (await frage(x, x.installFehler, absaetze(x.installFehlerText, e.message), x.seite)) await updates.openRelease()
    },
  }
}

module.exports = { updateAblauf, TEXTE }
