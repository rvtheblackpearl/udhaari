package routes

import (
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"app/handlers/apitokens"
	"app/handlers/contactentries"
	"app/handlers/contacts"
	"app/handlers/dashboard"
	"app/handlers/emailverifications"
	"app/handlers/groupactivities"
	"app/handlers/groupexpenserestores"
	"app/handlers/groupexpenses"
	"app/handlers/groupmembers"
	"app/handlers/groups"
	"app/handlers/groupsettlements"
	"app/handlers/entries"
	"app/handlers/importpreviews"
	"app/handlers/ledgerquestions"
	"app/handlers/imports"
	"app/handlers/me"
	"app/handlers/passwordresetcodes"
	"app/handlers/passwordresets"
	"app/handlers/passwords"
	"app/handlers/profile"
	"app/handlers/registrations"
	"app/handlers/sessions"
	"app/handlers/transcriptions"
	"app/handlers/verificationcodes"
)

// API routes answer under /api/v1 (APIPrefix in bootstrap/app.go)...
func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)

	route.Post("/auth/register", registrations.Store)
	route.Post("/auth/login", sessions.Store)
	route.Post("/auth/password/forgot", passwordresetcodes.Store)
	route.Post("/auth/password/reset", passwordresets.Store)

	route.Middleware(auth.Via(apitokens.User)).Group(func(route *routing.Router) {
		// Allowed before the email is confirmed.
		route.Get("/auth/me", me.Show)
		route.Post("/auth/logout", sessions.Destroy)
		route.Put("/auth/me", profile.Update)
		route.Put("/auth/password", passwords.Update)
		route.Delete("/auth/tokens", apitokens.Destroy)
		route.Post("/auth/email/code", verificationcodes.Store)
		route.Post("/auth/email/verify", emailverifications.Store)
	})

	// Everything else needs a confirmed email (403 "Your email address is not verified." otherwise).
	route.Middleware(auth.Via(apitokens.User), auth.RequireVerifiedEmail{}).Group(func(route *routing.Router) {

		route.Get("/dashboard", dashboard.Show)

		route.Get("/contacts", contacts.Index)
		route.Post("/contacts", contacts.Store)
		route.Get("/contacts/{contact}", contacts.Show).Where("contact", routing.Number)
		route.Put("/contacts/{contact}", contacts.Update).Where("contact", routing.Number)
		route.Delete("/contacts/{contact}", contacts.Destroy).Where("contact", routing.Number)
		route.Get("/contacts/{contact}/entries", contactentries.Index).Where("contact", routing.Number)

		route.Post("/entries", entries.Store)
		route.Put("/entries/{entry}", entries.Update).Where("entry", routing.Number)
		route.Delete("/entries/{entry}", entries.Destroy).Where("entry", routing.Number)

		route.Post("/imports/preview", importpreviews.Store)
		route.Post("/imports", imports.Store)
		route.Post("/ask", ledgerquestions.Store)

		// Groups: shared expenses, Splitwise style. Non-members get 404.
		route.Get("/groups", groups.Index)
		route.Post("/groups", groups.Store)
		route.Get("/groups/{group}", groups.Show).Where("group", routing.Number)
		route.Put("/groups/{group}", groups.Update).Where("group", routing.Number)
		route.Delete("/groups/{group}", groups.Destroy).Where("group", routing.Number)
		route.Post("/groups/{group}/members", groupmembers.Store).Where("group", routing.Number)
		route.Delete("/groups/{group}/members/{member}", groupmembers.Destroy).Where("group", routing.Number).Where("member", routing.Number)
		route.Get("/groups/{group}/expenses", groupexpenses.Index).Where("group", routing.Number)
		route.Post("/groups/{group}/expenses", groupexpenses.Store).Where("group", routing.Number)
		route.Put("/groups/{group}/expenses/{expense}", groupexpenses.Update).Where("group", routing.Number).Where("expense", routing.Number)
		route.Delete("/groups/{group}/expenses/{expense}", groupexpenses.Destroy).Where("group", routing.Number).Where("expense", routing.Number)
		route.Post("/groups/{group}/expenses/{expense}/restore", groupexpenserestores.Store).Where("group", routing.Number).Where("expense", routing.Number)
		route.Post("/groups/{group}/settlements", groupsettlements.Store).Where("group", routing.Number)
		route.Delete("/groups/{group}/settlements/{settlement}", groupsettlements.Destroy).Where("group", routing.Number).Where("settlement", routing.Number)
		route.Get("/groups/{group}/activity", groupactivities.Index).Where("group", routing.Number)
		route.Post("/transcriptions", transcriptions.Store).Limits(web.Limits{Uploads: 26 << 20})
	})
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}
