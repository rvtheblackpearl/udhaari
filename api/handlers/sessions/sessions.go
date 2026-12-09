package sessions

import (
	"errors"
	"strings"

	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/model"
	"go.laravel.com/rate"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/handlers/apitokens"
	"app/models"
)

const wrongCredentials = "Incorrect email or password."

// A real bcrypt hash of a random password, so a login for an unknown email takes as long as a wrong password...
const decoyHash = "$2a$12$dt7vCrg31o0rOgOc/ky./e9xq1uJRPTb4e/UGjdDnpJH2AiR6l6G6"

type Login struct {
	Email    string `json:"email" transform:"lowercase"`
	Password string `json:"password"`
}

func (f *Login) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Email, rule.Required, rule.Email),
		rule.Field(&f.Password, rule.Required),
	)
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[Login]()
	if err != nil {
		return web.Fail(err)
	}

	limit := rate.PerMinute(5)
	key := "login:" + strings.ToLower(form.Email) + "|" + r.IP()

	if _, err := rate.Check(r, key, limit); err != nil {
		if tooMany, ok := errors.AsType[*rate.TooManyAttemptsError](err); ok {
			return web.Fail(tooMany.On("email", "Too many login attempts. Please try again in a minute."))
		}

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
		if err := rate.Hit(r, key, limit); err != nil {
			return web.Fail(err)
		}

		return web.Invalid("email", wrongCredentials)
	}

	_ = rate.Clear(r, key)

	token, err := actions.IssueToken(r, &user, "web")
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
