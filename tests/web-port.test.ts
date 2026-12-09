import { describe, expect, it } from 'vitest';
import { resolveWebPort } from '../packages/cli/src/web-port.js';

describe('CSP_WEB_PORT', () => {
  it('nutzt ohne Wert den Standard 5173', () => {
    expect(resolveWebPort(undefined)).toBe(5173);
  });

  it('übernimmt gültige Werte inklusive der Grenzen', () => {
    expect(resolveWebPort('5201')).toBe(5201);
    expect(resolveWebPort('1')).toBe(1);
    expect(resolveWebPort('65535')).toBe(65535);
  });

  it.each(['0', '65536', '70000', 'abc', '', '52.5', ' 5201', '-1', '+80'])(
    'lehnt %j ab',
    (value) => {
      expect(() => resolveWebPort(value)).toThrow(
        /CSP_WEB_PORT must be between 1 and 65535/,
      );
    },
  );
});
