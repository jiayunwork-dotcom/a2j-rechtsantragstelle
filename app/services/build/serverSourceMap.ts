/**
 * Rewrites a generated SSR source map so every origin points at the
 * repository-relative source path instead of a build-machine path:
 *
 *  - leading "../.." segments are stripped from every `sources` entry
 *  - `sourceRoot` is set to "/", which Node's source map support resolves to
 *    stable "file:///app/..." URLs that remapStackTrace.mjs turns back into
 *    plain "app/..." paths
 *
 * With the default Vite output, the same frame would carry the absolute path
 * of whichever directory the build happened to run in.
 */
export function rewriteServerSourceMap(rawMap: string): string {
  const map = JSON.parse(rawMap) as {
    sourceRoot?: string;
    sources: string[];
  };
  map.sourceRoot = "/";
  map.sources = map.sources.map((source) =>
    source.replace(/^(\.\.\/)+/, ""),
  );
  return JSON.stringify(map);
}

/**
 * Appends the hidden source map reference to the server entry chunk. The map
 * sits next to the bundle in build/server, which is never served over HTTP
 * (only build/client is published), so the comment cannot leak to visitors.
 */
export function appendServerSourceMapComment(entryCode: string): string {
  return `${entryCode}\n//# sourceMappingURL=index.js.map\n`;
}
