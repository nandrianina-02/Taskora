/** Données structurées (CDC 3, SEO). Le contenu est sérialisé, jamais interprété comme du HTML. */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
