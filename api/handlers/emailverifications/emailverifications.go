// Package emailverifications confirms the signed-in user's email with the code we sent.
package emailverifications

import (
	"strconv"

	"go.laravel.com/date"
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

type VerifyForm struct {
	Code string `json:"code"`
}

func (f *VerifyForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Regex(`^\s*[0-9]{6}\s*$`).Message("Enter the 6-digit code from the email.")),
	)
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[VerifyForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()
	if user.Verified() {
		return web.JSON(map[string]any{"data": user})
	}

	key := "verify-try:" + strconv.FormatInt(user.ID, 10)
	if err := limits.Allow(r, key, "code", "Too many tries. Please wait a while and ask for a new code.", rate.PerHour(30)); err != nil {
		return web.Fail(err)
	}

	ok, err := actions.UseCode(r, user, models.CodeVerify, trim(form.Code))
	if err != nil {
		return web.Fail(err)
	}
	if !ok {
		return web.Invalid("code", "That code is wrong or has expired. Check the email or ask for a new code.")
	}

	if err := model.Update(r, user, db.Values{"email_verified_at": date.Now(r)}); err != nil {
		return web.Fail(err)
	}
	// Groups people added this email to now show up for them.
	if err := actions.ClaimInvites(r, user); err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"data": user})
}

func trim(code string) string {
	out := make([]byte, 0, 6)
	for i := 0; i < len(code); i++ {
		if code[i] >= '0' && code[i] <= '9' {
			out = append(out, code[i])
		}
	}
	return string(out)
}
