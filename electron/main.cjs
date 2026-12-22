// ───────────────────────────────────────────────────────────────────────────
// Der Electron-Hauptprozess des Gebaeude-Werkzeugs — bewusst so klein wie
// moeglich.
//
// WARUM ES IHN GIBT. Das Werkzeug laeuft im Browser vollstaendig; die
// Desktop-Fassung existiert, weil ein Gebaeude im Haus aufgenommen wird und
// dort selten ein Browser mit der richtigen Adresse offensteht. Sie bringt
// deshalb KEINE zusaetzliche Faehigkeit mit: kein IPC, kein Datei-Zugriff,
// kein Preload. Was hier nicht steht, kann auch nicht auseinanderlaufen — ein
// zweiter Schreibweg neben dem Store waere genau die zweite Wahrheit, gegen
// die dieses Repo sonst prueft, und er ginge am Vertrag vorbei
// (`mangelMelden` darf einen Mangel ablehnen).
//
// DIE EINE TATSACHE, DIE MAN WISSEN MUSS: die Ablage ist `localStorage`, und
// Electron haelt die in seinem eigenen `userData`-Bereich. Desktop-Fassung und
// Browser-Fassung teilen ihre Gebaeude-Aufnahme also NICHT — es sind zwei
// Aufnahmen auf demselben Rechner. Das steht auch in der README; hier steht
// es, weil an dieser Datei jemand vorbeikommt, der es sonst annimmt.
//
// UPDATES (#41) sind Sache dieser Huelle und laufen deshalb ganz hier: Pruefung
// beim Start und ueber Hilfe → „Check for updates…", Systemdialoge, kein IPC
// (`updater.cjs`, `updateAblauf.cjs`). Geladen und installiert wird nur auf
// ausdrueckliche Zustimmung.
// ───────────────────────────────────────────────────────────────────────────
const { app, BrowserWindow, Menu, dialog, shell } = require('electron')
const path = require('path')
const { createUpdates } = require('./updater.cjs')
const { updateAblauf, TEXTE } = require('./updateAblauf.cjs')

// `userData` leitet Electron aus `productName` ab. Seit der Umbenennung in
// „LZ Facility Planner" laege die localStorage-Aufnahme sonst in einem neuen,
// leeren Ordner — also auf den alten Namen festnageln, bevor ihn irgendwer liest.
if (app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Facility Planner'))

let fenster

function fensterAnlegen() {
  fenster = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'LZ Facility Planner',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })

  // Im Entwicklungsbetrieb der Vite-Server, sonst der gebaute Ordner.
  // `base: './'` in vite.config.ts ist die Voraussetzung dafuer, dass das
  // Laden per `file://` ueberhaupt funktioniert — absolute Pfade zeigten von
  // dort aus auf die Wurzel der Festplatte.
  if (process.env.VITE_DEV_SERVER_URL) {
    fenster.loadURL(process.env.VITE_DEV_SERVER_URL)
    fenster.webContents.openDevTools()
  } else {
    fenster.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  // Externe Adressen gehen in den Systembrowser, nicht in ein zweites
  // Electron-Fenster ohne Adresszeile: dort saehe der Nutzer nicht, wo er ist.
  fenster.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  fenster.webContents.on('will-navigate', (e, url) => {
    if (url !== fenster.webContents.getURL()) e.preventDefault()
  })

  fenster.on('closed', () => {
    fenster = null
  })
}

// ── Updates (#41) ──────────────────────────────────────────────────────────
/** Die Sprache steht im Speicher des Fensters (`src/i18n/index.ts`). Gelesen
 *  wird nur dieser eine Schluessel; geschrieben wird von hier aus nichts. */
async function sprache() {
  try {
    const wahl = await fenster.webContents.executeJavaScript("localStorage.getItem('facility-planner:sprache')")
    return wahl === 'de' ? 'de' : 'en'
  } catch {
    return 'en'
  }
}

const updates = createUpdates({
  loadUpdater: () => require('electron-updater').autoUpdater,
  app,
  shell,
  platform: process.platform,
  portable: !!process.env.PORTABLE_EXECUTABLE_FILE,
  send: (e) => { void ablauf.ereignis(e) },
})
const ablauf = updateAblauf({
  updates,
  sprache,
  zeige: (optionen) => (fenster ? dialog.showMessageBox(fenster, optionen) : dialog.showMessageBox(optionen)),
  fortschritt: (anteil) => { if (fenster) fenster.setProgressBar(anteil) },
})

/** Das uebliche Menue plus ein Eintrag. Ohne eigenes Menue gaebe es keinen Ort
 *  fuer die Pruefung; Kopieren, Zoom und Beenden kommen aus den Rollen. */
async function menueAnlegen() {
  const x = TEXTE[await sprache()]
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    { role: 'help', label: x.hilfe, submenu: [{ label: x.menue, click: () => { void ablauf.pruefe(true) } }] },
  ]))
}

app.whenReady().then(() => {
  fensterAnlegen()
  fenster.webContents.once('did-finish-load', () => {
    void menueAnlegen()
    void ablauf.pruefe(false)
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('activate', () => {
  if (fenster === null) fensterAnlegen()
})
