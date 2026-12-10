// Resolved by a Vite alias: `no-modules.ts` in this repo, the generated
// `.csp/admin-modules.ts` in an instance build (`csp build-admin`).
declare module 'csp-admin-modules' {
  const loaders: import('./modules.js').AdminModuleLoader[];
  export default loaders;
}
