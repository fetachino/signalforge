export class ApiError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorPayload(code, message, details) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return { error };
}

export function notFound(message = "Resource not found") {
  return new ApiError(404, "NOT_FOUND", message);
}

export function conflict(code, message, details) {
  return new ApiError(409, code, message, details);
}
