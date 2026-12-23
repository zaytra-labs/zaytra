export const ADMIN_REQUEST_ID_HEADER = "x-request-id";

export function parseAdminRequest(request: Request): {
  readonly accessToken?: string;
  readonly organizationId?: string;
  readonly projectId?: string;
  readonly projectName?: string;
} {
  const authorization = request.headers.get("authorization");
  let accessToken: string | undefined;
  if (authorization !== null) {
    const match = /^Bearer ([^\s,]+)$/i.exec(authorization);
    if (!match || match[1].length > 16_384) {
      throw new AdminRequestError(401, "TOKEN_INVALID");
    }
    accessToken = match[1];
  }

  const projectId = singleHeader(request, "x-project-id");
  const projectName = singleHeader(request, "x-project-name");
  if (projectName && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(projectName) || projectName.length > 63)) {
    throw new AdminRequestError(400, "ADMIN_PROJECT_NAME_INVALID");
  }
  if (projectId && (!projectName || projectId.length > 255)) {
    throw new AdminRequestError(400, "ADMIN_PROJECT_ID_INVALID");
  }
  const organizationId = singleHeader(request, "x-organization-id");
  if (organizationId && organizationId.length > 255) {
    throw new AdminRequestError(400, "ADMIN_ORGANIZATION_ID_INVALID");
  }
  return {
    ...(accessToken ? { accessToken } : {}),
    ...(organizationId ? { organizationId } : {}),
    ...(projectId ? { projectId } : {}),
    ...(projectName ? { projectName } : {}),
  };
}

export function parseAdminRequestId(request: Request): string | undefined {
  const requestId = singleHeader(request, ADMIN_REQUEST_ID_HEADER);
  if (requestId && requestId.length > 255) {
    throw new AdminRequestError(400, "ADMIN_REQUEST_ID_INVALID");
  }
  return requestId;
}

function singleHeader(request: Request, name: string): string | undefined {
  const value = request.headers.get(name)?.trim();
  if (!value) {
    return undefined;
  }
  if (value.includes(",")) {
    throw new AdminRequestError(400, "ADMIN_HEADER_INVALID");
  }
  return value;
}

export class AdminRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfter?: string,
    readonly logCode = code,
  ) {
    super(code);
  }
}
