// Which address of a site this platform links to: a local platform (development, tests) shows the
// local site from the site's preview origins, a hosted one the site's own URL. The platform's own host
// (`useRequestURL().hostname`, the same on the server and in the browser) says which, so a render never differs.
const LOCAL = ['localhost', '127.0.0.1']

export function siteOrigin(site: { url: string; previewOrigins: readonly string[] }, platformHost: string): string {
  const local = LOCAL.includes(platformHost)
  const pick = [site.url, ...site.previewOrigins].find((c) => LOCAL.includes(new URL(c).hostname) === local) ?? site.url
  return new URL(pick).origin
}
