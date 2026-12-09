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
	"app/handlers/entries"
	"app/handlers/importpreviews"
	"app/handlers/imports"
	"app/handlers/me"
	"app/handlers/passwords"
	"app/handlers/profile"
	"app/handlers/registrations"
	"app/handlers/sessions"
	"app/handlers/transcriptions"
)

// API routes answer under /api/v1 (APIPrefix in bootstrap/app.go)...
func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)

	route.Post("/auth/register", registrations.Store)
	route.Post("/auth/login", sessions.Store)

	route.Middleware(auth.Via(apitokens.User)).Group(func(route *routing.Router) {
		route.Get("/auth/me", me.Show)
		route.Post("/auth/logout", sessions.Destroy)
		route.Put("/auth/me", profile.Update)
		route.Put("/auth/password", passwords.Update)
		route.Delete("/auth/tokens", apitokens.Destroy)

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
		route.Post("/transcriptions", transcriptions.Store).Limits(web.Limits{Uploads: 26 << 20})
	})
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}
