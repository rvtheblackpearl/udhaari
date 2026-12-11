package registrations

import (
	"log/slog"

	"go.laravel.com/hash"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
	"app/support/rules"
)

type SignUp struct {
	Name       string `json:"name"`
	Email      string `json:"email" transform:"lowercase"`
	Password   string `json:"password"`
	DeviceName string `json:"device_name"`
}

func (f *SignUp) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(100)),
		rule.Field(&f.Email, rule.Required, rule.Email, rules.Email, rule.Max(255), model.Unique[models.User]().Message("This email is already registered.")),
		rule.Field(&f.Password, rule.Required, rule.Min(8), hash.Password),
		rule.Field(&f.DeviceName, rule.Max(50)),
	)
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[SignUp]()
	if err != nil {
		return web.Fail(err)
	}
	if err := limits.Signup(r); err != nil {
		return web.Fail(err)
	}

	hashed, err := hash.Make(r, form.Password)
	if err != nil {
		return web.Fail(err)
	}

	user := models.User{Name: rules.Clean(form.Name), Email: form.Email, Password: hashed}
	if err := model.Create(r, &user); err != nil {
		return web.Fail(err)
	}

	if err := actions.SendCode(r, &user, models.CodeVerify); err != nil {
		// The account exists; the app offers "Send a new code" if this email didn't go out.
		slog.ErrorContext(r, "Sending the confirmation code failed.", "error", err)
	}

	token, err := actions.IssueToken(r, &user, form.DeviceName)
	if err != nil {
		return web.Fail(err)
	}

	return web.Created(map[string]any{"token": token, "user": user})
}
