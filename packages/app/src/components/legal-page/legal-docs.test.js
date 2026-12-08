import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The legal pages are built from these files (src/pages/[lang]/privacy.astro
// and terms.astro). Reading them here checks every language in milliseconds;
// the legal spec checks that Astro renders one.
const directory = fileURLToPath(new URL("../../legal", import.meta.url));
const languages = readdirSync(directory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const documents = languages.flatMap((language) =>
  ["privacy", "terms"].map((kind) => ({
    kind,
    language,
    markdown: readFileSync(join(directory, language, `${kind}.md`), "utf8"),
  }))
);
const frontmatter = (markdown) => {
  const block = /^---\n([\s\S]*?)\n---/.exec(markdown)?.[1] ?? "";
  const field = (name) => new RegExp(`^${name}: (.+)$`, "m").exec(block)?.[1]?.trim();
  return { title: field("title"), updated: field("updated") };
};

describe("legal documents", () => {
  test("every language has a privacy policy and terms of use", () => {
    expect(languages.length).toBeGreaterThan(0);
    expect(documents).toHaveLength(languages.length * 2);
    for (const { markdown } of documents) {
      expect(markdown).toMatch(/^## /m);
    }
  });

  test("each document has its title and update date", () => {
    for (const { language, kind, markdown } of documents) {
      const { title, updated } = frontmatter(markdown);
      expect(title, `${language}/${kind} title`).toBeTruthy();
      expect(updated, `${language}/${kind} updated`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isFinite(Date.parse(updated)), `${language}/${kind} date`).toBe(true);
    }
  });

  test("every language's terms link to Google's additional terms", () => {
    for (const { language, markdown } of documents.filter(
      (document) => document.kind === "terms"
    )) {
      expect(markdown, `${language} terms`).toContain("https://maps.google.com/help/terms_maps/");
    }
  });

  test("the English terms say no crawling, scraping or AI use", () => {
    const english = documents.find(({ language, kind }) => language === "en" && kind === "terms");
    expect(english.markdown).toContain("## No crawling, scraping or AI use");
  });
});
