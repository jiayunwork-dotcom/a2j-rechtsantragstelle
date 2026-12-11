import type { NextFunction, Request, Response } from "express";

/**
 * Source maps are never published. The express.static middlewares already
 * skip missing files, but without this guard the React Router handler would
 * render its error page (HTTP 500) for any remaining *.map request.
 * Answering 404 here keeps map files undiscoverable through the site.
 */
export function blockSourceMapRequests(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (request.path.endsWith(".map")) {
    response.status(404).type("txt").send("Not found");
    return;
  }
  next();
}
