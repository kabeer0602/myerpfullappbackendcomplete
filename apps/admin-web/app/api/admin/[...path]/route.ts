import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const cookie = "erp_admin_access";
const refreshCookie = "erp_admin_refresh";
const allowed = new Map<string, RegExp>([
  ["GET", /^(summary|me|categories|sources|submissions|plans|payments)$/],
  ["POST", /^(sources|submissions\/[0-9a-f-]{36}\/review)$/],
  ["PUT", /^(categories\/[A-Za-z0-9_]{1,32}|plans\/[A-Za-z0-9_-]{1,32})$/],
]);

type Context = { params: Promise<{ path: string[] }> };
type Tokens = { access_token: string; refresh_token: string };

function attributes(request: NextRequest) {
  const secure = process.env.ERP_ADMIN_SECURE_COOKIE === "true" || request.nextUrl.protocol === "https:";
  return { httpOnly: true, secure, sameSite: "strict" as const, path: "/api/admin" };
}

function save(response: NextResponse, request: NextRequest, tokens: Tokens) {
  const options = attributes(request);
  response.cookies.set(cookie, tokens.access_token, options);
  response.cookies.set(refreshCookie, tokens.refresh_token, options);
  return response;
}

function clear(response: NextResponse, request: NextRequest) {
  const options = { ...attributes(request), maxAge: 0 };
  response.cookies.set(cookie, "", options);
  response.cookies.set(refreshCookie, "", options);
  return response;
}

function outbound(path: string, options: RequestInit = {}) {
  const origin = process.env.ERP_API_ORIGIN ?? "http://127.0.0.1:8000";
  return fetch(new URL("/api/v1" + path, origin), { ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
}

async function send(request: NextRequest, context: Context) {
  const { path } = await context.params;
  const endpoint = path.join("/");
  const method = request.method;
  if (method !== "GET") {
    const requestOrigin = request.headers.get("origin");
    const trustedOrigin = process.env.ERP_ADMIN_ORIGIN;
    if (!requestOrigin || requestOrigin !== (trustedOrigin ?? request.nextUrl.origin)) {
      return NextResponse.json({ detail: "Request origin denied" }, { status: 403 });
    }
  }
  try {
    if (method === "POST" && endpoint === "login") {
      const input = await request.json();
      const login = await outbound("/admin/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: input.identifier, password: input.password, code: input.code, device_name: "Admin web" }),
      });
      if (!login.ok) return relay(login);
      const tokens: Tokens = await login.json();
      const authorization = { Authorization: "Bearer " + tokens.access_token };
      const admin = await outbound("/admin/me", { headers: authorization });
      if (!admin.ok) {
        await outbound("/auth/sessions/" + sessionId(tokens.access_token), { method: "DELETE", headers: authorization });
        return relay(admin);
      }
      return save(await relay(admin), request, tokens);
    }
    if (method === "POST" && endpoint === "refresh") {
      const previous = request.cookies.get(refreshCookie)?.value;
      if (!previous) return NextResponse.json({ detail: "Sign in to continue" }, { status: 401 });
      const response = await outbound("/auth/refresh", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: previous }),
      });
      if (!response.ok) return response.status === 401 ? clear(await relay(response), request) : relay(response);
      return save(NextResponse.json({ ready: true }), request, await response.json());
    }
    const token = request.cookies.get(cookie)?.value;
    if (!token) {
      return NextResponse.json({ detail: "Sign in to continue" }, { status: 401 });
    }
    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    if (method === "POST" && endpoint === "logout") {
      const response = await outbound("/auth/sessions/" + sessionId(token), { method: "DELETE", headers });
      if (response.status === 404 || response.ok) return clear(new NextResponse(null, { status: 204 }), request);
      return relay(response);
    }
    if (!allowed.get(method)?.test(endpoint)) return NextResponse.json({ detail: "Route not found" }, { status: 404 });
    return relay(await outbound("/admin/" + endpoint, {
      method, headers, body: method === "GET" ? undefined : await request.text(),
    }));
  } catch {
    return NextResponse.json({ detail: "The ERP service is temporarily unavailable" }, { status: 503 });
  }
}

function sessionId(token: string) {
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  if (typeof claims.sid !== "string" || !/^[0-9a-f-]{36}$/.test(claims.sid)) throw new Error("Invalid session");
  return claims.sid;
}

async function relay(upstream: Response) {
  const headers = { "Cache-Control": "no-store", "X-Request-ID": upstream.headers.get("X-Request-ID") ?? "" };
  if (upstream.status === 204) return new NextResponse(null, { status: 204, headers });
  return NextResponse.json(await upstream.json(), { status: upstream.status, headers });
}

export const GET = send;
export const POST = send;
export const PUT = send;
