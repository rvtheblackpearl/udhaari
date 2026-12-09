package contactentries

import (
	"go.laravel.com/web"

	"app/handlers/contacts"
	"app/models"
)

func Index(r *web.Request) *web.Response {
	contact, err := contacts.Find(r)
	if err != nil {
		return web.Fail(err)
	}

	entries, err := models.EntriesOf(r.User[models.User]()).
		WhereEq("contact_id", contact.ID).
		OrderByDesc("entry_date").
		OrderByDesc("id").
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	for i := range entries {
		entries[i].ContactName = contact.Name
	}

	return web.JSON(map[string]any{"data": entries})
}
