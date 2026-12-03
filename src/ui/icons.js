/**
 * The few Lucide icons (https://lucide.dev, ISC licence) the app uses, inlined
 * so there's no build step. They draw in `currentColor`, so they follow the theme.
 * The same SVGs are written straight into index.html where the markup is static.
 */

const PATHS = {
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}
