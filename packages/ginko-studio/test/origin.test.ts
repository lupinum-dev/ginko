import { describe, expect, it } from 'vitest'
import { siteOrigin } from '../app/utils/origin'

const site = (previewOrigins: string[]) => ({ url: 'https://www.example.com/', previewOrigins })

describe('siteOrigin', () => {
  // Wrong behaviour caught: the origin followed the browser's window, so the server rendered another address than the
  // client (a hydration mismatch), and a hosted platform opened in a browser on localhost linked the local site.
  it.each([
    { name: 'a local platform with a local preview origin', host: 'localhost', previews: ['http://localhost:3100'], origin: 'http://localhost:3100' },
    { name: 'a local platform on 127.0.0.1', host: '127.0.0.1', previews: ['http://127.0.0.1:3100'], origin: 'http://127.0.0.1:3100' },
    { name: 'a local platform without a local preview origin', host: 'localhost', previews: [], origin: 'https://www.example.com' },
    { name: 'a hosted platform', host: 'studio.example.org', previews: ['http://localhost:3100'], origin: 'https://www.example.com' },
  ])('$name: $origin', ({ host, previews, origin }) => {
    expect(siteOrigin(site(previews), host)).toBe(origin)
  })
})
