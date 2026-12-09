import { describe, expect, it } from 'vitest';
import * as ui from '../packages/cli/src/ui.js';

const plain = ui.createColors(false);
const colored = ui.createColors(true);
// eslint-disable-next-line no-control-regex
const ansi = /\u001b\[\d+m/;

describe('CLI-Ausgabe', () => {
  it('zeigt das CSP-Logo in der Hilfe, farbig nur bei Farbunterstützung', () => {
    const text = ui.help(plain, '1.2.3');
    expect(text).toContain('██╔════╝');
    expect(text).toContain('CLI v1.2.3');
    expect(text).not.toMatch(ansi);
    expect(ui.help(colored, '1.2.3')).toMatch(ansi);
    // Logo hat feste Breite, sonst verrutschen die Farbgrenzen
    for (const line of ui.banner(plain).split('\n'))
      expect(line).toHaveLength(24);
  });

  it('listet alle Befehle und Optionen in der Hilfe auf', () => {
    const text = ui.help(plain);
    for (const entry of [
      'init <verzeichnis>',
      'validate',
      'inspect',
      'migrate',
      'dev',
      'build',
      'start',
      'plugin add <paket>',
      'plugin remove <name>',
      'plugin list',
      '--config',
      '--mode',
      '--production',
      '--json',
      '--version',
      '--help',
    ])
      expect(text).toContain(entry);
  });

  it('formatiert Fehler und verweist bei Bedienfehlern auf die Hilfe', () => {
    expect(ui.failure(new Error('kaputt'), plain)).toBe('✖ kaputt');
    expect(ui.failure('text', plain)).toBe('✖ text');
    expect(ui.failure(new ui.UsageError('falsch'), plain)).toContain(
      'csp --help',
    );
    expect(ui.failure(new Error('x'), colored)).toMatch(ansi);
  });

  it('formatiert Plugin-Liste, Validierung und Init-Hinweise', () => {
    expect(ui.pluginList(['a', 'b'], plain)).toBe('Plugins (2)\n  • a\n  • b');
    expect(ui.pluginList([], plain)).toContain('Keine Plugins');
    const valid = ui.validated({ id: 'demo', plugins: ['a'] }, true, plain);
    expect(valid).toContain('Profil gültig (Produktionsprüfung bestanden)');
    expect(valid).toContain('demo');
    const init = ui.initialized('mein-portal', plain);
    expect(init).toContain('cd mein-portal');
    expect(init).toContain('pnpm install');
  });

  it('formatiert Dauern', () => {
    expect(ui.duration(850)).toBe('850 ms');
    expect(ui.duration(3200)).toBe('3.2 s');
  });
});
