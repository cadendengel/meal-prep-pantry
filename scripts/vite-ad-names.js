// 'ad' or 'ads' with a dash, dot, underscore, slash or the end of the name on
// both sides, so 'loads.css' and 'upload-ad12cd34.js' are not matched.
const AD_WORD = /(^|[-._/])ads?($|[-._/])/i;
const SCRIPT_OR_STYLESHEET = /\.(js|mjs|css)$/i;

/**
 * Tell whether ad blockers are likely to refuse a built file because of its name.
 *
 * @param {string} fileName - The path inside the build output, with forward slashes
 * @returns {boolean} True for a script or stylesheet with 'ad' or 'ads' as a word
 */
export function isAdName(fileName) {
  return SCRIPT_OR_STYLESHEET.test(fileName) && AD_WORD.test(fileName);
}

/**
 * Vite plugin that fails the build when a script or stylesheet it generates has
 * a name that ad blockers refuse to load, which would leave their users with a
 * page that has no styles or does not start.
 *
 * @returns {import('vite').Plugin} The plugin
 */
export function adNamesPlugin() {
  return {
    name: 'ad-names',
    generateBundle: {
      // After the other plugins, so files they add to the bundle are checked too.
      order: 'post',
      handler(options, bundle) {
        const refused = Object.keys(bundle).filter(isAdName);
        if (refused.length === 0) return;
        this.error(
          `ad-names: ad blockers refuse to load ${refused.join(', ')}; `
          + 'rename so that "ad" or "ads" is not a word of its own'
        );
      },
    },
  };
}
