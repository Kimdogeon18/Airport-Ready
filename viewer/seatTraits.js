// Keep the bit order in sync with crawler/make_viewer_data.py.
export const TRAITS = [
  'window', 'aisle', 'middle', 'extra_legroom', 'front_preferred', 'exit_row',
  'bassinet', 'first_rows_of_aircraft', 'bulkhead', 'lavatory_may_be_premium',
]
export const RESTRICTIONS = ['pet_designated', 'disabled_designated', 'restricted_seat', 'exit_row_requirements']
export const CABIN_LABELS = { F: '일등석', C: '비즈니스석', V: '프리미엄석', Y: '일반석' }

const traitBits = Object.fromEntries(TRAITS.map((name, index) => [name, 1 << index]))
const restrictionBits = Object.fromEntries(RESTRICTIONS.map((name, index) => [name, 1 << index]))

export function hasSeatTrait(seat, trait) {
  return Boolean(seat?.[1] & traitBits[trait])
}

export function hasSeatRestriction(seat, restriction) {
  return Boolean(seat?.[2] & restrictionBits[restriction])
}
