/** CSS-Länge in Millimetern. Seitenkomponenten rechnen durchgängig in echten mm. */
export function mm(value: number): string {
  return `${Number(value.toFixed(3))}mm`;
}
