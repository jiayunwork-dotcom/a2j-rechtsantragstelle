// oxlint-disable no-console
// Enables source-mapped stack traces for the production server.
//
// The SSR build emits build/server/index.js together with a hidden source map
// whose `sources` are repository-relative paths (see vite.config.ts). Node's
// source map cache resolves bundled positions (build/server/index.js:line:col)
// back to those origins, and the custom prepareStackTrace below strips the
// "file:///" prefix so frames read e.g.
// "app/services/redis/redisClient.ts:15:24" — identical in every deployment
// directory and without any machine-specific absolute path.
import { findSourceMap, setSourceMapsSupport } from "node:module";

/** @returns {() => void} restores the previous prepareStackTrace hook */
export function enableSourceMapStackTraceRemapping() {
  setSourceMapsSupport(true);
  const originalPrepareStackTrace = Error.prepareStackTrace;

  Error.prepareStackTrace = (error, callSites) => {
    const header = `${error.name}: ${error.message}`;
    const frames = callSites.map(
      (callSite) => `    at ${formatCallSite(callSite)}`,
    );
    return [header, ...frames].join("\n");
  };

  return () => {
    Error.prepareStackTrace = originalPrepareStackTrace;
  };
}

/** @param {NodeJS.CallSite} callSite */
function formatCallSite(callSite) {
  const location = renderLocation(callSite);
  const functionName = renderFunctionName(callSite);

  if (!functionName) return location;
  if (callSite.isConstructor?.()) return `new ${functionName} (${location})`;
  return `${functionName} (${location})`;
}

/** @param {NodeJS.CallSite} callSite */
function renderFunctionName(callSite) {
  const methodName = callSite.getMethodName();
  const functionName = callSite.getFunctionName();
  const typeName = callSite.getTypeName();

  if (!functionName) return null;
  if (methodName && typeName && functionName.endsWith(`.${methodName}`)) {
    return `${typeName}.${methodName}`;
  }
  return functionName;
}

/** @param {NodeJS.CallSite} callSite */
function renderLocation(callSite) {
  if (callSite.isNative?.()) return "native";

  const mapped = remapLocation(callSite);
  if (mapped) return mapped;

  const fileName = callSite.getFileName();
  const lineNumber = callSite.getLineNumber();
  const columnNumber = callSite.getColumnNumber();
  if (!fileName || lineNumber === null || columnNumber === null) {
    return fileName ?? "";
  }
  return `${fileName}:${lineNumber}:${columnNumber}`;
}

/** @param {NodeJS.CallSite} callSite */
function remapLocation(callSite) {
  const fileName = callSite.getFileName();
  const lineNumber = callSite.getLineNumber();
  const columnNumber = callSite.getColumnNumber();
  if (!fileName || lineNumber === null || columnNumber === null) return null;

  const sourceMap = findSourceMap(fileName);
  if (!sourceMap) return null;

  const entry = sourceMap.findEntry(lineNumber - 1, columnNumber - 1);
  if (!entry) return null;

  // sourceRoot "/" plus repository-relative sources surface as
  // "file:///app/..." URLs; turn them back into "app/..." paths.
  const repoRelativeSource = entry.originalSource
    .replace(/^file:\/\/\//, "")
    .replace(/^\//, "");

  return `${repoRelativeSource}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
}
