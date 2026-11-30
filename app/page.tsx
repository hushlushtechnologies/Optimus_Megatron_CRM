import { redirect } from "next/navigation";

/*
|--------------------------------------------------------------------------
| ROOT
|--------------------------------------------------------------------------
|
| public-route: renders nothing. It redirects to /admin, where proxy.ts takes
| over and sends a signed-out visitor to /login with a redirectTo. Nothing is
| disclosed before that redirect.
|
| WHAT WAS HERE BEFORE
|
| A Sprint 1 component gallery, headed "Phase 3 — Component Check", showing
| buttons, inputs and badges. It was reachable by anyone, with no sign-in, and
| it shipped in the production build.
|
| It also collided with the Phase 16 domain decision from both directions:
|
|   optimusmegatron.com/admin      -> this file fights the real website's root
|   admin.optimusmegatron.com      -> the subdomain's home page IS the gallery
|
| A redirect is right under either, which is why this is a redirect rather
| than a deletion: removing the file would leave a 404 at the root of an admin
| subdomain, and a person who types the bare domain should land at the login
| screen, not an error.
|
| Not a rewrite of the gallery somewhere else, either. The components are
| exercised by the real screens; a page that renders every one of them in
| isolation was scaffolding for a week in Sprint 1, not documentation.
*/

export default function RootPage() {
  redirect("/admin");
}
