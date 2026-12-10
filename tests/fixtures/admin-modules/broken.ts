// Throws on import: the shell must show a hint and stay usable.
export default (() => {
  throw new Error('csp-admin-fixture-broken: failing on purpose');
})();
