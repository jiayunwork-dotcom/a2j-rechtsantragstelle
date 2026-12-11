import { describe, expect, it } from "vitest";
import {
  appendServerSourceMapComment,
  rewriteServerSourceMap,
} from "../serverSourceMap";

describe("rewriteServerSourceMap", () => {
  it("rewrites build-machine relative sources to repository-relative paths", () => {
    const raw = JSON.stringify({
      version: 3,
      file: "index.js",
      sources: [
        "../../app/services/redis/redisClient.ts",
        "../../app/expressApp.ts",
        "../../node_modules/.pnpm/ioredis@6.1.1/node_modules/ioredis/index.js",
        "../../data/pdf/fonts/placeholder",
      ],
      sourcesContent: [],
      mappings: "",
    });

    const map = JSON.parse(rewriteServerSourceMap(raw));

    expect(map.sourceRoot).toBe("/");
    expect(map.sources).toEqual([
      "app/services/redis/redisClient.ts",
      "app/expressApp.ts",
      "node_modules/.pnpm/ioredis@6.1.1/node_modules/ioredis/index.js",
      "data/pdf/fonts/placeholder",
    ]);
  });

  it("leaves already repository-relative sources untouched", () => {
    const raw = JSON.stringify({
      version: 3,
      file: "index.js",
      sources: ["app/entry.server.tsx"],
      sourcesContent: [],
      mappings: "",
    });

    const map = JSON.parse(rewriteServerSourceMap(raw));

    expect(map.sources).toEqual(["app/entry.server.tsx"]);
  });

  it("does not keep any source that escapes the repository root", () => {
    const raw = JSON.stringify({
      version: 3,
      file: "index.js",
      sources: ["../../../../etc/passwd", "../../app/routes.ts"],
      sourcesContent: [],
      mappings: "",
    });

    const map = JSON.parse(rewriteServerSourceMap(raw));

    expect(map.sources).toEqual(["etc/passwd", "app/routes.ts"]);
    expect(
      map.sources.every((source: string) => !source.startsWith("..")),
    ).toBe(true);
  });
});

describe("appendServerSourceMapComment", () => {
  it("appends a hidden source map reference to the entry chunk", () => {
    const code = "const bundled = true;";

    const result = appendServerSourceMapComment(code);

    expect(result.endsWith("\n//# sourceMappingURL=index.js.map\n")).toBe(true);
    expect(result.startsWith(code)).toBe(true);
  });
});
