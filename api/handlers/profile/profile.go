package profile

import (
	"log/slog"
	"strings"

	"go.laravel.com/db"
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

type ProfileForm struct {
	Name            string `json:"name"`
	Email           string `json:"email" transform:"lowercase"`
	CurrentPassword string `json:"current_password"`
	// UpiID is optional; leave it out to keep the current one, send "" or null to remove it.
	// (Sometimes, because "" arrives as null after ConvertEmptyStrings, same as "not sent".)
	UpiID validation.Sometimes[*string] `json:"upi_id"`
}

func (f *ProfileForm) Rules(r *web.Request) (validation.Rules, error) {
	user := r.User[models.User]()

	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(100)),
		rule.Field(&f.Email, rule.Required, rule.Email, rules.Email, rule.Max(255),
			model.Unique[models.User]().Ignore(user).Message("This email is already registered.")),
		rule.Field(&f.CurrentPassword, rule.Max(1000)).Label("current password"),
		rule.Field(&f.UpiID, rule.Max(100), rules.UPI).Label("UPI ID"),
	), nil
}

// Update saves the name and email. Changing the email also needs the current password,
// so someone holding a stolen token can't move the account to their own address.
func Update(r *web.Request) *web.Response {
	form, err := r.Validate[ProfileForm]()
	if err != nil {
		return web.Fail(err)
	}

	user := r.User[models.User]()
	if form.Email != user.Email {
		check := limits.NewPasswordCheck(user)
		if err := check.Check(r); err != nil {
			return web.Fail(err)
		}
		if form.CurrentPassword == "" {
			return web.Invalid("current_password", "Enter your current password to change your email.")
		}
		if !hash.Check(form.CurrentPassword, user.Password) {
			if err := check.Failed(r); err != nil {
				return web.Fail(err)
			}
			return web.Invalid("current_password", "Your current password is incorrect.")
		}
		check.Succeeded(r)
	}

	values := db.Values{"name": rules.Clean(form.Name), "email": form.Email}
	if upiValue, sent := form.UpiID.Get(); sent {
		if upi := rules.CleanPtr(upiValue); upi != nil {
			values["upi_id"] = strings.ToLower(*upi)
		} else {
			values["upi_id"] = nil // "" / null removes it
		}
	}
	emailChanged := form.Email != user.Email
	if emailChanged {
		values["email_verified_at"] = nil // the new address has to be confirmed
	}
	// Update the saved row, not the copy from the auth guard: "changed or not" is decided
	// against what's in the database (e.g. removing a UPI ID).
	fresh, err := model.Find[models.User](r, user.ID)
	if err != nil {
		return web.Fail(err)
	}
	if err := model.Update(r, &fresh, values); err != nil {
		return web.Fail(err)
	}
	*user = fresh
	if emailChanged {
		if err := actions.SendCode(r, user, models.CodeVerify); err != nil {
			slog.ErrorContext(r, "Sending the confirmation code failed.", "error", err)
		}
	}

	return web.JSON(map[string]any{"data": fresh})
}
