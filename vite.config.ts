import { sentryVitePlugin } from "@sentry/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { envOnlyMacros } from "vite-env-only";
import {
  appendServerSourceMapComment,
  rewriteServerSourceMap,
} from "./app/services/build/serverSourceMap.ts";

const isStorybook = process.argv[1]?.includes("storybook");
const isVitest = process.env.VITEST !== undefined;
const isAppBuild = !isStorybook && !isVitest;
const useSentry = isAppBuild && Boolean(process.env.SENTRY_AUTH_TOKEN);

const sentryConfig = {
  org: "digitalservice",
  project: "a2j-rast",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
};

/**
 * Keeps the hidden SSR source map in build/server and makes every mapped frame
 * point at the repository-relative source path:
 *
 *  - `sources` entries lose their leading "../.." segments and `sourceRoot` is
 *    set to "/", so origins render as "app/..." regardless of the deployment
 *    directory (see remapStackTrace.mjs).
 *  - a `sourceMappingURL` comment is appended to the server bundle so Node's
 *    source map cache discovers the map sitting next to it. The map is never
 *    served over HTTP (only build/client is), so the comment cannot leak.
 */
function serverSourceMapPlugin(): Plugin {
  return {
    name: "server-sourcemap-repo-paths",
    apply: "build",
    enforce: "post",
    generateBundle(options, bundle) {
      const outputDir = options.dir?.replaceAll("\\", "/") ?? "";
      if (!outputDir.endsWith("build/server")) return;

      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type !== "asset" || !fileName.endsWith(".map")) continue;
        if (typeof chunk.source !== "string") continue;
        chunk.source = rewriteServerSourceMap(chunk.source);
      }

      const entryChunk = bundle["index.js"];
      if (entryChunk?.type === "chunk" && bundle["index.js.map"]) {
        entryChunk.code = appendServerSourceMapComment(entryChunk.code);
      }
    },
  };
}

export default defineConfig((config) => ({
  server: {
    port: 3000,
    hmr: { protocol: "ws", port: 24678 },
  },
  plugins: [
    envOnlyMacros(),
    isAppBuild && reactRouter(),
    useSentry && sentryVitePlugin(sentryConfig),
    isAppBuild && serverSourceMapPlugin(),
    tailwindcss(),
  ],
  environments: {
    client: {
      build: {
        // Client maps are only generated for the Sentry upload; the plugin
        // removes them from the output afterwards.
        sourcemap: useSentry ? undefined : false,
      },
    },
    ssr: {
      build: {
        // Hidden maps stay next to the server bundle without being referenced
        // by any client-served asset.
        sourcemap: "hidden",
      },
    },
  },
  build: {
    target: config.isSsrBuild ? "esnext" : undefined, // Allows top-level await in server-only files
  },
  resolve: {
    tsconfigPaths: true,
    // Ensures react/react-router are never instantiated twice (once via
    // Vite's SSR module graph, once via Node's native resolution from a
    // dependency like @rvf/react-router), which otherwise causes
    // "useActionData must be used within a data router" errors.
    dedupe: ["react", "react-dom", "react-router"],
    ...(isVitest ? { conditions: ["module-sync"] } : {}),
  },
  ssr: {
    // @rvf/react-router (and @rvf/react) ship a dual CJS/ESM build without an
    // "exports" map. Left externalized, Node may load their own copy of
    // react-router separately from the one used by entry.server.tsx,
    // creating a second DataRouterContext and breaking hooks like
    // useActionData with "must be used within a data router". Bundling them
    // through Vite's SSR graph keeps a single react-router instance.
    // Only needed for the actual app (dev/build), not under Vitest, where
    // forcing them through vite-node's transform pipeline instead splits
    // @rvf/react into a separate instance from the one used directly in
    // component tests, breaking "useFormContext must be used within a
    // FormProvider".
    noExternal: isVitest
      ? ["@digitalservicebund/icons"]
      : ["@digitalservicebund/icons", "@rvf/react-router", "@rvf/react"],
  },
  test: {
    globals: true,
    environment: "node",
    env: { TZ: "Europe/Berlin" },
    pool: "threads",
    coverage: {
      provider: "istanbul",
      include: ["app/**/*.{ts,tsx}"],
      exclude: [
        "app/**/__test__/**",
        "app/routes/**",
        "app/services/gerichtsfinder/readme.md",
      ],
      reporter: ["text", "lcov"],
    },
    projects: [
      {
        extends: true,
        test: {
          include: ["app/**/__test__/*.test.ts"],
          exclude: ["app/**/__test__/*.test.tsx"],
          name: "unit",
        },
      },
      {
        extends: true,
        test: {
          setupFiles: ["vitest.setup.ts"],
          include: ["app/**/__test__/*.test.tsx"],
          name: "component",
          environment: "jsdom",
        },
      },
      {
        extends: true,
        test: {
          dir: "./tests/integration",
          name: "integration",
          pool: "forks",
        },
      },
    ],
  },
}));
