import { apiResponseWithRefresh } from "@/lib/api/server";
import { visitorHeaders } from "@/lib/api/visitorHeaders";

/** Hands back the API's status and body untouched: an error stays an error. */
async function forward(request: Request, path: string[], method: string) {
  const url = new URL(request.url);
  const target = `/${path.join("/")}${url.search}`;
  const body =
    method === "GET" || method === "DELETE" ? undefined : await request.text();

  const response = await apiResponseWithRefresh(target, {
    method,
    body,
    headers: visitorHeaders(request.headers),
  });
  const contentType = response.headers.get("Content-Type");
  return new Response(response.status === 204 ? null : await response.text(), {
    status: response.status,
    headers: contentType ? { "Content-Type": contentType } : undefined,
  });
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, ctx: Ctx) {
  return forward(request, (await ctx.params).path, "GET");
}
export async function POST(request: Request, ctx: Ctx) {
  return forward(request, (await ctx.params).path, "POST");
}
export async function PATCH(request: Request, ctx: Ctx) {
  return forward(request, (await ctx.params).path, "PATCH");
}
export async function PUT(request: Request, ctx: Ctx) {
  return forward(request, (await ctx.params).path, "PUT");
}
export async function DELETE(request: Request, ctx: Ctx) {
  return forward(request, (await ctx.params).path, "DELETE");
}
