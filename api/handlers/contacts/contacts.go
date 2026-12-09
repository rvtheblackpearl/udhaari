package contacts

import (
	"strings"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type ContactForm struct {
	Name  string  `json:"name"`
	Phone *string `json:"phone"`
	Note  *string `json:"note"`
}

func (f *ContactForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rule.Max(100)),
		rule.Field(&f.Phone, rule.Max(20), rule.Regex(`^[0-9+\-() ]+$`).Message("Enter a valid phone number.")),
		rule.Field(&f.Note, rule.Max(255)),
	)
}

type Filters struct {
	Search string `json:"search"`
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

	contact := models.Contact{
		UserID: r.User[models.User]().ID,
		Name:   form.Name,
		Phone:  form.Phone,
		Note:   form.Note,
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
		"name":  form.Name,
		"phone": form.Phone,
		"note":  form.Note,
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

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}
