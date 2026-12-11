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

type CodeForm struct {
	// IfNone sends a code only when the user has no active one. The code screen asks
	// this way when it opens, so accounts that never got a code (such as ones created
	// before confirmation existed) receive one, without replacing a code just emailed.
	IfNone bool `json:"if_none"`
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[CodeForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()
	if user.Verified() {
		return web.NoContent()
	}

	if form.IfNone {
		active, err := actions.HasActiveCode(r, user, models.CodeVerify)
		if err != nil {
			return web.Fail(err)
		}
		if active {
			return web.NoContent()
		}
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
