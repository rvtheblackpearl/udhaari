package passwords

import (
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/handlers/apitokens"
	"app/models"
	"app/support/limits"
)

type ChangePassword struct {
	CurrentPassword string `json:"current_password"`
	Password        string `json:"password"`
}

func (f *ChangePassword) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.CurrentPassword, rule.Required, rule.Max(1000)).Label("current password"),
		rule.Field(&f.Password, rule.Required, rule.Min(8), hash.Password,
			rule.Different(&f.CurrentPassword).Message("Choose a password different from your current one.")).Label("new password"),
	)
}

// Update changes the password and signs out every other device, keeping only the token this request used...
func Update(r *web.Request) *web.Response {
	form, err := r.Validate[ChangePassword]()
	if err != nil {
		return web.Fail(err)
	}

	user := r.User[models.User]()
	check := limits.NewPasswordCheck(user)
	if err := check.Check(r); err != nil {
		return web.Fail(err)
	}
	if !hash.Check(form.CurrentPassword, user.Password) {
		if err := check.Failed(r); err != nil {
			return web.Fail(err)
		}
		return web.Invalid("current_password", "Your current password is incorrect.")
	}
	check.Succeeded(r)

	hashed, err := hash.Make(r, form.Password)
	if err != nil {
		return web.Fail(err)
	}
	if err := model.Update(r, user, db.Values{"password": hashed}); err != nil {
		return web.Fail(err)
	}

	others := model.Query[models.APIToken]().WhereEq("user_id", user.ID)
	current, err := apitokens.Current(r)
	if err != nil && !db.IsNotFound(err) {
		return web.Fail(err)
	}
	if err == nil {
		others = others.WhereNe("id", current.ID)
	}
	if _, err := others.Delete(r); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}
