package entries

import (
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/models"
)

const maxAmountPaise int64 = 10_000_000_000 // ₹10 crore...

type EntryForm struct {
	ContactID   int64      `json:"contact_id"`
	Type        string     `json:"type"`
	AmountPaise int64      `json:"amount_paise"`
	EntryDate   date.Date  `json:"entry_date"`
	DueDate     *date.Date `json:"due_date"`
	Note        *string    `json:"note"`
}

func (f *EntryForm) Rules(r *web.Request) (validation.Rules, error) {
	user := r.User[models.User]()

	return validation.For(f,
		rule.Field(&f.ContactID, rule.Required,
			model.Exists[models.Contact]().Where("user_id", user.ID).Message("Contact not found.")).Label("contact"),
		rule.Field(&f.Type, rule.Required, rule.In("gave", "got")),
		rule.Field(&f.AmountPaise, rule.Required, rule.Between(int64(1), maxAmountPaise)).Label("amount"),
		rule.Field(&f.EntryDate, rule.Required).Label("date"),
		rule.Field(&f.Note, rule.Max(255)),
	), nil
}

func (f *EntryForm) values() db.Values {
	return db.Values{
		"contact_id":   f.ContactID,
		"type":         f.Type,
		"amount_paise": f.AmountPaise,
		"entry_date":   f.EntryDate,
		"due_date":     f.DueDate,
		"note":         f.Note,
	}
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[EntryForm]()
	if err != nil {
		return web.Fail(err)
	}

	entry := models.Entry{
		UserID:      r.User[models.User]().ID,
		ContactID:   form.ContactID,
		Type:        models.EntryType(form.Type),
		AmountPaise: form.AmountPaise,
		EntryDate:   form.EntryDate,
		DueDate:     form.DueDate,
		Note:        form.Note,
	}
	if err := model.Create(r, &entry); err != nil {
		return web.Fail(err)
	}

	return web.Created(map[string]any{"data": entry})
}

func Update(r *web.Request) *web.Response {
	entry, err := find(r)
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[EntryForm]()
	if err != nil {
		return web.Fail(err)
	}

	if err := model.Update(r, &entry, form.values()); err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"data": entry})
}

func Destroy(r *web.Request) *web.Response {
	entry, err := find(r)
	if err != nil {
		return web.Fail(err)
	}

	if err := model.Delete(r, &entry); err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}

func find(r *web.Request) (models.Entry, error) {
	id, err := r.PathInt("entry")
	if err != nil {
		return models.Entry{}, err
	}

	return models.EntriesOf(r.User[models.User]()).Find(r, id)
}
