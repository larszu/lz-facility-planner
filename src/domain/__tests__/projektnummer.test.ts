import { describe, expect, it } from 'vitest'
import { leseGebaeude, serialisiereGebaeude } from '../gebaeudeDatei'
import { leeresGebaeude } from '../modell'
import { useGebaeudeStore } from '../store/gebaeudeStore'

// Zentrale Projektnummer am Gebaeude: optional, von Hand, reist in der Datei mit.
describe('Projektnummer am Gebaeude', () => {
  it('eine Datei ohne Nummer laedt wie bisher', () => {
    const g = leseGebaeude(serialisiereGebaeude(leeresGebaeude('h', 'Haus')))
    expect(g).not.toBeNull()
    expect(g!.projektnummer).toBeUndefined()
  })

  it('die Nummer geht durch Speichern und Laden', () => {
    const datei = serialisiereGebaeude({ ...leeresGebaeude('h', 'Haus'), projektnummer: '2026_042' })
    expect(leseGebaeude(datei)!.projektnummer).toBe('2026_042')
  })

  it('setzen trimmt, leer entfernt das Feld', () => {
    const s = useGebaeudeStore.getState()
    s.projektnummerSetzen('  S2026_007 ')
    expect(useGebaeudeStore.getState().gebaeude.projektnummer).toBe('S2026_007')
    useGebaeudeStore.getState().projektnummerSetzen('  ')
    expect('projektnummer' in useGebaeudeStore.getState().gebaeude).toBe(false)
  })
})
