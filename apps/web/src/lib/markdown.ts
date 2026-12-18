import { Marked, type Tokens } from "marked";

/**
 * Pages rédigées par l'équipe (CDC 15, 16). Le HTML brut est retiré et seuls
 * les liens http(s), mailto et relatifs sont gardés : un compte d'équipe
 * compromis ne doit pas pouvoir injecter de script dans le site public.
 */
const marked = new Marked({
  gfm: true,
  renderer: {
    html: () => "",
    link(this: { parser: { parseInline(tokens: Tokens.Generic[]): string } }, token: Tokens.Link) {
      const text = this.parser.parseInline(token.tokens);
      const href = token.href.trim();
      if (!/^(https?:\/\/|mailto:|\/|#)/i.test(href)) return text;
      const external = /^https?:\/\//i.test(href);
      return `<a href="${escapeAttribute(href)}"${external ? ' rel="noopener noreferrer" target="_blank"' : ""}>${text}</a>`;
    },
    image: () => "",
  },
});

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export function renderMarkdown(source: string): string {
  return marked.parse(source, { async: false });
}
