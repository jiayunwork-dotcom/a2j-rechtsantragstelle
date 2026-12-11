import type { NextFunction, Request, Response } from "express";
import { blockSourceMapRequests } from "../blockSourceMapRequests";

function buildResponse() {
  const response = {
    status: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
  } as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    type: ReturnType<typeof vi.fn>;
    send: ReturnType<typeof vi.fn>;
  };
  return response;
}

describe("blockSourceMapRequests", () => {
  const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    "/assets/entry.client-abc123.js.map",
    "/assets/styles.kern-def456.css.map",
    "/nested/dir/file.js.map",
  ])("answers 404 for source map request %s", (path) => {
    const request = { path } as Request;
    const response = buildResponse();

    blockSourceMapRequests(request, response, next);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.type).toHaveBeenCalledWith("txt");
    expect(response.send).toHaveBeenCalledWith("Not found");
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["/assets/entry.client-abc123.js", "/favicon.svg", "/", "/beratung"])(
    "passes non-map requests through to the next handler (%s)",
    (path) => {
      const request = { path } as Request;
      const response = buildResponse();

      blockSourceMapRequests(request, response, next);

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).not.toHaveBeenCalled();
    },
  );
});
