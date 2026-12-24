/** The service line (content/serviceLine.md; `id` is its entry): the phone and email of the person who answers it, from content/people/ (`contactId` is that person's entry),
 *  and when it answers (`hourGroups`: the hours split at ", ", so a day group such as "Sat 8:00–12:00" never breaks). Undefined while that person has no phone. Awaited. */
export async function useServiceLine() {
  const line = await useGinko('serviceLine')
  return computed(() => {
    const contact = line.value.data.contact
    const person = contact?.data
    return contact && person?.phone ? { id: line.value.id, contactId: contact.id, phone: person.phone, email: person.email || undefined, hours: line.value.data.hours, hourGroups: line.value.data.hours.split(', ') } : undefined
  })
}
