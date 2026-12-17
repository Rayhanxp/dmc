// Dev-only stand-in "photos" for the previews (media PR): a drawn SVG figure as a data URL, generated in code.
// No real photo is ever kept in git (media brief §3); this is never shown outside /dev pages.
export function samplePic(hue: number, kind: "person" | "logo" = "person"): string {
  const bg = `hsl(${hue} 45% 78%)`, fg = `hsl(${hue} 35% 38%)`;
  const body = kind === "person"
    ? `<rect width="96" height="96" fill="${bg}"/><circle cx="48" cy="38" r="17" fill="${fg}"/><path d="M14 96c2-22 16-32 34-32s32 10 34 32z" fill="${fg}"/>`
    : `<circle cx="48" cy="48" r="44" fill="${bg}"/><path d="M48 18l26 15v30L48 78 22 63V33z" fill="${fg}"/><circle cx="48" cy="48" r="11" fill="${bg}"/>`;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${body}</svg>`)}`;
}
