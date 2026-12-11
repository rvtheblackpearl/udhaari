// Package verificationcodes emails the signed-in user a code to confirm their address.
package verificationcodes

import (
	"strconv"

	"go.laravel.com/rate"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
)

func Store(r *web.Request) *web.Response {
	user := r.User[models.User]()
	if user.Verified() {
		return web.NoContent()
	}

	key := "verify-code:" + strconv.FormatInt(user.ID, 10)
	if err := limits.Allow(r, key, "code", "Please wait a minute before asking for another code.", rate.PerMinute(1), rate.PerHour(6)); err != nil {
		return web.Fail(err)
	}
	if err := actions.SendCode(r, user, models.CodeVerify); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}
