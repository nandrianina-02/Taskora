/** Ne transmet au navigateur que les espaces de textes utiles à la page. */
export function pick(messages: Record<string, unknown>, namespaces: string[]): Record<string, unknown> {
  return Object.fromEntries(namespaces.filter((key) => key in messages).map((key) => [key, messages[key]]));
}
