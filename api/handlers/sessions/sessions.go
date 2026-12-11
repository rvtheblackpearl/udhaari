package sessions

import (
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/handlers/apitokens"
	"app/models"
	"app/support/limits"
)

const wrongCredentials = "Incorrect email or password."

// A real bcrypt hash of a random password, so a login for an unknown email takes as long as a wrong password...
const decoyHash = "$2a$12$dt7vCrg31o0rOgOc/ky./e9xq1uJRPTb4e/UGjdDnpJH2AiR6l6G6"

type Login struct {
	Email      string `json:"email" transform:"lowercase"`
	Password   string `json:"password"`
	DeviceName string `json:"device_name"`
}

func (f *Login) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Email, rule.Required, rule.Email, rule.Max(255)),
		rule.Field(&f.Password, rule.Required, rule.Max(1000)),
		rule.Field(&f.DeviceName, rule.Max(50)),
	)
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[Login]()
	if err != nil {
		return web.Fail(err)
	}

	guard := limits.NewLogin(r, form.Email)
	if err := guard.Check(r); err != nil {
		return web.Fail(err)
	}

	user, err := model.Query[models.User]().WhereEq("email", form.Email).First(r)
	if err != nil && !db.IsNotFound(err) {
		return web.Fail(err)
	}

	if err != nil || !hash.Check(form.Password, user.Password) {
		if err != nil {
			hash.Check(form.Password, decoyHash)
		}
		if err := guard.Failed(r); err != nil {
			return web.Fail(err)
		}

		return web.Invalid("email", wrongCredentials)
	}

	guard.Succeeded(r)

	token, err := actions.IssueToken(r, &user, form.DeviceName)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"token": token, "user": user})
}

func Destroy(r *web.Request) *web.Response {
	token, err := apitokens.Current(r)
	if err != nil {
		return web.Fail(err)
	}

	if err := model.Delete(r, &token); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}
