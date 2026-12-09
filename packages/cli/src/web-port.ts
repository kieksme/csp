const defaultWebPort = 5173;

/** Port des Frontend-Dev-Servers aus `CSP_WEB_PORT`; ungültige Werte (auch leer) brechen ab. */
export function resolveWebPort(value: string | undefined): number {
  if (value === undefined) return defaultWebPort;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535)
    throw new Error('CSP_WEB_PORT must be between 1 and 65535');
  return port;
}
