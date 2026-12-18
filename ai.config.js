/* The study assistant settings.
 *
 * enabled  false keeps the feature invisible to every visitor. It turns on
 *          when this is true, or for one browser with ?ai=1 in the address.
 * proxy    The Vercel function that holds the model keys and does the work.
 * pass     The shared passphrase the proxy checks. It is deliberately public:
 *          it only stops a stranger from pointing scripts at the proxy, and
 *          the real limits live in the proxy (origin check, per-IP rate cap).
 */
window.CW_AI_CONFIG = {
  enabled: false,
  proxy: 'https://batu-study-ai.vercel.app/api/explain',
  pass: 'batu-20716e4926ffa92587fe2a471fcbb8956524d5c15bd98f0d',
  label: 'شرح'
};
