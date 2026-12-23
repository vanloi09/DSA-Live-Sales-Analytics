/** Font used by the canvas charts: read from the --font CSS variable so the whole app uses one font. */
export function appFont() {
  return getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || '"Times New Roman", Times, serif';
}
