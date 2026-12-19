import jwt, { JwtPayload } from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";

import { ErrorResponse } from "@sproot/api/v2/Responses";

// Validates JWT tokens in either the Authorization header or cookie
export function authorize(isAuthEnabled: string, jwtSecret: string) {
  return function authenticateMiddleware(request: Request, response: Response, next: NextFunction) {
    if (isAuthEnabled.toLowerCase() != "true") {
      next();
      return;
    }
    const details: string[] = [];
    const errorResponse: ErrorResponse = {
      statusCode: 401,
      error: {
        name: "Unauthorized",
        url: request.originalUrl,
        details: details,
      },
      ...response.locals["defaultProperties"],
    };

    let token = request.headers["authorization"] ?? request.cookies["jwt_token"] ?? null;

    if (!token) {
      details.push("Missing JWT.");
      response.status(401).json(errorResponse);
      return;
    }
    try {
      if (token.startsWith("Bearer ")) {
        token = token.slice(7, token.length);
      }
      const decoded = jwt.verify(token, jwtSecret) as JwtPayload;

      if (decoded["csrf-token"]) {
        const csrf = request.headers["x-csrf-token"];
        if (csrf !== decoded["csrf-token"]) {
          details.push("Invalid CSRF token.");
          response.status(401).json(errorResponse);
          return;
        }
      }

      response.locals["username"] = decoded["username"];
      next();
      return;
    } catch {
      details.push("Invalid JWT.");
      response.status(401).json(errorResponse);
      return;
    }
  };
}
