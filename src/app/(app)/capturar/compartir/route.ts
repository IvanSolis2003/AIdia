export function POST(request: Request) {
  return Response.redirect(new URL("/capturar", request.url), 303);
}
