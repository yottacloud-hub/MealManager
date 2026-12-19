/** « Rex », « Rex et Minou », « Rex, Minou et Caramel » */
export function petsLabel(names: string[]) {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`
}
