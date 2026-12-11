// Package passwordresetcodes emails a password reset code ("Forgot password").
package passwordresetcodes

import (
	"log/slog"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/rate"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
)

type ForgotForm struct {
	Email string `json:"email" transform:"lowercase"`
}

func (f *ForgotForm) Rules() validation.Rules {
	return validation.For(f, rule.Field(&f.Email, rule.Required, rule.Email, rule.Max(255)))
}

// Store always answers 204, whether or not the email has an account, so the form
// can't be used to find out who uses Udhaari.
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[ForgotForm]()
	if err != nil {
		return web.Fail(err)
	}
	if err := limits.Allow(r, "reset-code-ip:"+r.IP(), "email", "Too many requests. Please try again later.", rate.PerHour(10)); err != nil {
		return web.Fail(err)
	}
	// Per address: quietly skip extra sends so nobody can flood someone's inbox.
	if _, err := rate.Attempt(r, "reset-code:"+form.Email, rate.PerMinute(1), rate.PerHour(5)); err != nil {
		return web.NoContent()
	}

	user, err := model.Query[models.User]().WhereEq("email", form.Email).First(r)
	if db.IsNotFound(err) {
		return web.NoContent()
	}
	if err != nil {
		return web.Fail(err)
	}

	if err := actions.SendCode(r, &user, models.CodeReset); err != nil {
		// Answer 204 anyway: an error here would reveal that the address has an account.
		slog.ErrorContext(r, "Sending a password reset code failed.", "error", err)
	}

	return web.NoContent()
}
