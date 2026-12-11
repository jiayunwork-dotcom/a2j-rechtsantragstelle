// oxlint-disable no-console
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const originalPrepareStackTrace = Error.prepareStackTrace;

const VLQ_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeVlq(value) {
  let encoded = "";
  let digit = value < 0 ? (-value << 1) | 1 : value << 1;
  do {
    let chunk = digit & 31;
    digit >>= 5;
    if (digit > 0) chunk |= 32;
    encoded += VLQ_CHARS[chunk];
  } while (digit > 0);
  return encoded;
}

/**
 * Encodes a source map segment list. Each segment is
 * [generatedColumn, sourceIndex, originalLine, originalColumn] on a single
 * generated line, matching the one-line shape of the bundled server entry.
 */
function encodeSingleLineMap(segments, source) {
  const mappings = segments
    .map(([generatedColumn, sourceIndex, originalLine, originalColumn], i) => {
      const previous = segments[i - 1];
      const genDelta = generatedColumn - (previous?.[0] ?? 0);
      const sourceDelta = sourceIndex - (previous?.[1] ?? 0);
      const lineDelta = originalLine - (previous?.[2] ?? 0);
      const columnDelta = originalColumn - (previous?.[3] ?? 0);
      return [genDelta, sourceDelta, lineDelta, columnDelta]
        .map(encodeVlq)
        .join("");
    })
    .join(",");

  return {
    version: 3,
    file: "index.js",
    sourceRoot: "/",
    sources: [source],
    sourcesContent: [
      [
        "export function createRedisClient(url) {",
        "  throw new TypeError('Invalid URL');",
        "}",
      ].join("\n"),
    ],
    names: [],
    mappings,
  };
}

/**
 * Regression tests for remapStackTrace.mjs.
 *
 * Run with plain Node (not Vitest) because the module manipulates the global
 * Error.prepareStackTrace hook and Node's source map cache, which must be
 * isolated from the test runner's own hooks.
 */
async function main() {
  const root = await mkdtemp(join(tmpdir(), "remap-stacktrace-"));
  try {
    await setupFixture(root);
    const { enableSourceMapStackTraceRemapping } = await import(
      pathToFileURL(join(repositoryRoot, "remapStackTrace.mjs")).href
    );
    enableSourceMapStackTraceRemapping();

    const error = await runBundledApp(root);
    const frames = error.stack.split("\n").slice(1);

    assert(
      frames.some((frame) =>
        frame.includes("app/services/redis/redisClient.ts:2:3"),
      ),
      "expected a mapped repository-relative redisClient.ts frame, got:\n" +
        error.stack,
    );
    assert(
      frames.every((frame) => !frame.includes(root)),
      "no frame must contain the machine-specific deployment path, got:\n" +
        error.stack,
    );
    assert(
      !error.stack.includes("throw new TypeError"),
      "stack must not contain inlined source content, got:\n" + error.stack,
    );

    // Frames without a source map (Node internals) stay untouched.
    assert(
      frames.some((frame) => frame.includes("node:internal")),
      "expected Node internal frames to remain unmapped, got:\n" + error.stack,
    );

    console.log("remapStackTrace.mjs: all assertions passed");
  } finally {
    Error.prepareStackTrace = originalPrepareStackTrace;
    await rm(root, { recursive: true, force: true });
  }
}

async function setupFixture(root) {
  // Bundle mirrors build/server/index.js: one generated line with the throw
  // mapped onto source line 2 column 3 (1-based), same shape as the rewritten
  // SSR map produced by app/services/build/serverSourceMap.ts.
  const generated =
    "function createRedisClient(url){throw new TypeError('Invalid URL');}";
  const throwColumn = generated.indexOf("throw new TypeError");
  const map = encodeSingleLineMap(
    [
      [0, 0, 0, 0],
      [throwColumn, 0, 1, 2],
    ],
    "app/services/redis/redisClient.ts",
  );

  const bundledApp = `${generated}
createRedisClient("not-a-url");
//# sourceMappingURL=index.js.map
`;
  await mkdir(join(root, "build/server"), { recursive: true });
  await writeFile(join(root, "build/server/index.js.map"), JSON.stringify(map));
  await writeFile(join(root, "build/server/index.js"), bundledApp);
}

async function runBundledApp(root) {
  try {
    await import(
      pathToFileURL(join(root, "build/server/index.js")).href +
        "?t=" +
        Date.now()
    );
    throw new Error("fixture app was expected to throw");
  } catch (error) {
    return error;
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
