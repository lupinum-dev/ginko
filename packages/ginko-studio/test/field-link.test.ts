// @vitest-environment happy-dom
// A text with `format: 'link'` in the entry form: a typed address, or a page of the site picked by its title.
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, test } from 'vitest'
import { computed } from 'vue'
import { EDITOR_LINK_TARGETS } from '../app/components/editor/context.ts'
import type { Field } from '@lupinum/ginko'
import GinkoField from '../app/components/fields/GinkoField.vue'
import GinkoFieldLink from '../app/components/fields/GinkoFieldLink.vue'
import { REFS } from '../app/components/fields/refs.ts'

const provide = {
  [EDITOR_LINK_TARGETS as symbol]: () => ({ pages: { home: { de: '/' } }, routed: ['referenzen'] }),
  [REFS as symbol]: { options: (brick: () => string) => computed(() => (brick() === 'referenzen' ? [{ id: 'k57gs', title: 'Gesäuse Nationalpark' }] : [])), brickLabel: () => 'Referenzen' },
}
const wrappers: Array<{ unmount(): void }> = []
afterEach(() => { wrappers.splice(0).forEach((w) => w.unmount()); document.body.innerHTML = '' })
const mounted = (modelValue: string) => {
  const wrapper = mount(GinkoFieldLink, { props: { id: 'button', modelValue, invalid: false }, attachTo: document.body, global: { provide } })
  wrappers.push(wrapper)
  wrapper.get('input').element.focus()
  return wrapper
}

describe('a link target field', () => {
  // Wrong behaviour caught: the box showed the stored `$referenzen.k57gs`, which the owner cannot read.
  test('shows a stored page by its title', async () => {
    const field = { type: 'text', label: 'Ziel', format: 'link' } as Field
    const wrapper = mount(GinkoField, { props: { field, modelValue: '$referenzen.k57gs', path: 'button', locale: 'de', locales: ['de'], issues: [] }, attachTo: document.body, global: { provide } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.get('input').element.value).toBe('Gesäuse Nationalpark')
  })

  // Wrong behaviour caught: the owner had to type an address by hand (and wrote `dokumentation/ueber-uns`).
  test('typing a title lists the page; picking it stores the route link and shows the title', async () => {
    const wrapper = mounted('')
    await wrapper.get('input').setValue('gesause')
    await flushPromises()
    const option = wrapper.findAll('[role="option"]').find((o) => o.text().includes('Gesäuse Nationalpark'))!
    expect(option.text()).toContain('Referenzen')
    await option.trigger('click')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual(['$referenzen.k57gs'])
    expect(wrapper.get('input').element.value).toBe('Gesäuse Nationalpark')
  })

  // Wrong behaviour caught: a search left in the form kept its list open under the box while the owner worked elsewhere.
  test('the list shows only while the box has the focus', async () => {
    const wrapper = mounted('')
    await wrapper.get('input').setValue('gesause')
    await flushPromises()
    expect(wrapper.findAll('[role="option"]')).toHaveLength(1)
    const elsewhere = document.body.appendChild(document.createElement('button'))
    elsewhere.focus()
    await flushPromises()
    expect(wrapper.findAll('[role="option"]')).toHaveLength(0)
  })

  // Wrong behaviour caught: a typed `/#termin` was taken as a search for a page and changed into one.
  test('a typed address is stored as typed and lists no page', async () => {
    const wrapper = mounted('')
    await wrapper.get('input').setValue('/#termin')
    await flushPromises()
    expect(wrapper.findAll('[role="option"]')).toHaveLength(0)
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual(['/#termin'])
  })
})
