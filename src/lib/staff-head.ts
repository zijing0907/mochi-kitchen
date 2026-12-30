/** What a staff page tells the browser about itself. None of them belongs in a search engine. */
export const staffHead = (name: string, description: string) => () => {
  const title = `${name} — Mochi's Little Kitchen`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
};
