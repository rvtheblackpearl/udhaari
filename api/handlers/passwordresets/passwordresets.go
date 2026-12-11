// Package passwordresets sets a new password with an emailed code and signs the user in.
package passwordresets

import (
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/model"
	"go.laravel.com/rate"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
)

const wrongCode = "That code is wrong or has expired. Ask for a new one."

type ResetForm struct {
	Email      string `json:"email" transform:"lowercase"`
	Code       string `json:"code"`
	Password   string `json:"password"`
	DeviceName string `json:"device_name"`
}

func (f *ResetForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Email, rule.Required, rule.Email, rule.Max(255)),
		rule.Field(&f.Code, rule.Required, rule.Regex(`^\s*[0-9]{6}\s*$`).Message("Enter the 6-digit code from the email.")),
		rule.Field(&f.Password, rule.Required, rule.Min(8), hash.Password).Label("new password"),
		rule.Field(&f.DeviceName, rule.Max(50)),
	)
}

// Store checks the code, sets the new password, signs out every device and returns a
// fresh token. Entering the emailed code also proves the address, so it counts as verified.
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[ResetForm]()
	if err != nil {
		return web.Fail(err)
	}
	if err := limits.Allow(r, "reset-try-ip:"+r.IP(), "code", "Too many tries. Please try again later.", rate.PerHour(30)); err != nil {
		return web.Fail(err)
	}
	if err := limits.Allow(r, "reset-try:"+form.Email, "code", "Too many tries. Please ask for a new code later.", rate.PerHour(10)); err != nil {
		return web.Fail(err)
	}

	user, err := model.Query[models.User]().WhereEq("email", form.Email).First(r)
	if db.IsNotFound(err) {
		return web.Invalid("code", wrongCode)
	}
	if err != nil {
		return web.Fail(err)
	}

	ok, err := actions.UseCode(r, &user, models.CodeReset, digits(form.Code))
	if err != nil {
		return web.Fail(err)
	}
	if !ok {
		return web.Invalid("code", wrongCode)
	}

	hashed, err := hash.Make(r, form.Password)
	if err != nil {
		return web.Fail(err)
	}
	values := db.Values{"password": hashed}
	if !user.Verified() {
		values["email_verified_at"] = date.Now(r)
	}
	if err := model.Update(r, &user, values); err != nil {
		return web.Fail(err)
	}
	if _, err := model.Query[models.APIToken]().WhereEq("user_id", user.ID).Delete(r); err != nil {
		return web.Fail(err)
	}

	token, err := actions.IssueToken(r, &user, form.DeviceName)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"token": token, "user": user})
}

func digits(code string) string {
	out := make([]byte, 0, 6)
	for i := 0; i < len(code); i++ {
		if code[i] >= '0' && code[i] <= '9' {
			out = append(out, code[i])
		}
	}
	return string(out)
}
