package contacts

import (
	"errors"
	"strings"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
	"app/support/rules"
)

type ContactForm struct {
	Name  string  `json:"name"`
	Phone *string `json:"phone"`
	Note  *string `json:"note"`
}

func (f *ContactForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(100)),
		rule.Field(&f.Phone, rule.Max(20), rule.Regex(`^\s*\+?[0-9() -]+\s*$`).Message("Enter a valid phone number."), rules.Phone),
		rule.Field(&f.Note, rules.PlainText, rule.Max(255)),
	)
}

type Filters struct {
	Search string `json:"search"`
}

func (f *Filters) Rules() validation.Rules {
	return validation.For(f, rule.Field(&f.Search, rule.Max(100)))
}

func Index(r *web.Request) *web.Response {
	filters, err := r.Query[Filters]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	query := models.ContactsOf(user)
	if search := strings.TrimSpace(filters.Search); search != "" {
		pattern := "%" + escapeLike(search) + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Contact]) *model.Builder[models.Contact] {
			return q.WhereLike("name", pattern, false).OrWhereLike("phone", pattern, false)
		})
	}

	contacts, err := query.Get(r)
	if err != nil {
		return web.Fail(err)
	}

	if err := actions.WithBalances(r, user, contacts); err != nil {
		return web.Fail(err)
	}
	actions.SortByActivity(contacts)

	return web.JSON(map[string]any{"data": contacts})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[ContactForm]()
	if err != nil {
		return web.Fail(err)
	}

	user := r.User[models.User]()
	if err := limits.CanAddContacts(r, user, 1); err != nil {
		return limitReached(err)
	}

	contact := models.Contact{
		UserID: user.ID,
		Name:   rules.Clean(form.Name),
		Phone:  rules.CleanPtr(form.Phone),
		Note:   rules.CleanPtr(form.Note),
	}
	if err := model.Create(r, &contact); err != nil {
		return web.Fail(err)
	}

	return web.Created(map[string]any{"data": contact})
}

func Show(r *web.Request) *web.Response {
	contact, err := Find(r)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"data": contact})
}

func Update(r *web.Request) *web.Response {
	contact, err := Find(r)
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[ContactForm]()
	if err != nil {
		return web.Fail(err)
	}

	if err := model.Update(r, &contact, db.Values{
		"name":  rules.Clean(form.Name),
		"phone": rules.CleanPtr(form.Phone),
		"note":  rules.CleanPtr(form.Note),
	}); err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"data": contact})
}

func Destroy(r *web.Request) *web.Response {
	contact, err := Find(r)
	if err != nil {
		return web.Fail(err)
	}

	if err := model.Delete(r, &contact); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}

// Find loads the route's contact with its balance, scoped to the logged-in user...
func Find(r *web.Request) (models.Contact, error) {
	id, err := r.PathInt("contact")
	if err != nil {
		return models.Contact{}, err
	}
	user := r.User[models.User]()

	contact, err := models.ContactsOf(user).Find(r, id)
	if err != nil {
		return models.Contact{}, err
	}

	list := []models.Contact{contact}
	if err := actions.WithBalances(r, user, list); err != nil {
		return models.Contact{}, err
	}

	return list[0], nil
}

// limitReached turns limits.ErrTooMuchData into a 422 the apps can show; other errors stay 500.
func limitReached(err error) *web.Response {
	if errors.Is(err, limits.ErrTooMuchData) {
		return web.Invalid("name", "You've reached the limit of people for one account.")
	}
	return web.Fail(err)
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}
