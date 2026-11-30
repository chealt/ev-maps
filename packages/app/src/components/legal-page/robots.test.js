import { describe, expect, test } from "bun:test";

// public/robots.txt, served as it is: our terms keep crawlers out.
const robots = await Bun.file(new URL("../../../public/robots.txt", import.meta.url)).text();

// Its groups: the user agents of consecutive User-agent lines, and the
// Allow and Disallow rules after them (a Sitemap line belongs to none).
const groups = [];
for (const line of robots.split("\n")) {
  const match = /^(User-agent|Allow|Disallow):\s*(\S+)/.exec(line);
  if (!match) {
    continue;
  }
  const [, field, value] = match;
  const last = groups.at(-1);
  if (field !== "User-agent") {
    last.rules.push(`${field}: ${value}`);
  } else if (last && !last.rules.length) {
    last.agents.push(value);
  } else {
    groups.push({ agents: [value], rules: [] });
  }
}
const rulesFor = (agent) => groups.find(({ agents }) => agents.includes(agent))?.rules;

describe("robots.txt", () => {
  test("keeps AI crawlers out of everything", () => {
    expect(rulesFor("GPTBot")).toEqual(["Disallow: /"]);
    expect(rulesFor("ClaudeBot")).toEqual(["Disallow: /"]);
    expect(rulesFor("CCBot")).toEqual(["Disallow: /"]);
    expect(rulesFor("Google-Extended")).toEqual(["Disallow: /"]);
    expect(rulesFor("PerplexityBot")).toEqual(["Disallow: /"]);
  });

  test("keeps every other crawler out of the API only", () => {
    expect(rulesFor("*")).toEqual(["Disallow: /api/"]);
  });
});
