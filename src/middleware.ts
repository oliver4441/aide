export { default } from "next-auth/middleware";

export const config = {
  // Every authenticated dashboard route must be gated by NextAuth's session
  // check before the client-side dashboard layout renders. An empty matcher
  // leaves /dashboard/* publicly reachable (the layout only has client gates),
  // so this list must never be emptied again.
  matcher: ["/dashboard/:path*"],
};
