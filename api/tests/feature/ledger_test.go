package feature_test

import (
	"fmt"
	"testing"

	"app/database/factories"
	"app/models"
	"app/tests"
)

type created struct {
	Data struct {
		ID int64 `json:"id"`
	} `json:"data"`
}

func TestBalancesAndDashboardAddUp(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	client = client.ActingAs(&user)

	rahul := client.PostJSON("/api/v1/contacts", map[string]any{"name": "Rahul", "phone": "98765 43210"}).
		AssertCreated().JSON[created]().Data.ID
	amit := client.PostJSON("/api/v1/contacts", map[string]any{"name": "Amit"}).
		AssertCreated().JSON[created]().Data.ID

	entry := func(contact int64, kind string, paise int64, day string) {
		client.PostJSON("/api/v1/entries", map[string]any{
			"contact_id":   contact,
			"type":         kind,
			"amount_paise": paise,
			"entry_date":   day,
			"note":         "test",
		}).AssertCreated()
	}
	entry(rahul, "gave", 150_000, "2026-12-01")
	entry(rahul, "got", 50_050, "2026-12-05")
	entry(amit, "got", 200_000, "2026-12-03")

	client.GetJSON(fmt.Sprintf("/api/v1/contacts/%d", rahul)).
		AssertOK().
		AssertJSONPath("data.balance_paise", 99_950).
		AssertJSONPath("data.last_entry_at", "2026-12-05")

	client.GetJSON("/api/v1/contacts").
		AssertOK().
		AssertJSONCount("data", 2).
		AssertJSONPath("data.0.name", "Rahul").
		AssertJSONPath("data.1.balance_paise", -200_000)

	client.GetJSON(fmt.Sprintf("/api/v1/contacts/%d/entries", rahul)).
		AssertOK().
		AssertJSONCount("data", 2).
		AssertJSONPath("data.0.amount_paise", 50_050)

	client.GetJSON("/api/v1/dashboard").
		AssertOK().
		AssertJSONPath("data.to_get_paise", 99_950).
		AssertJSONPath("data.to_give_paise", 200_000).
		AssertJSONPath("data.net_paise", -100_050).
		AssertJSONPath("data.contacts_count", 2).
		AssertJSONCount("data.recent", 3).
		AssertJSONPath("data.recent.0.contact_name", "Rahul")
}

func TestContactsCanBeSearched(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	owned := func(c *models.Contact) { c.UserID = user.ID }
	client.Create(factories.Contact, owned, func(c *models.Contact) { c.Name = "Rahul Sharma" })
	client.Create(factories.Contact, owned, func(c *models.Contact) { c.Name = "Amit" })

	client.ActingAs(&user).GetJSON("/api/v1/contacts?search=sharma").
		AssertOK().
		AssertJSONCount("data", 1).
		AssertJSONPath("data.0.name", "Rahul Sharma")
}

func TestUsersCannotTouchSomeoneElsesLedger(t *testing.T) {
	client := tests.New(t)
	owner := client.Create(factories.User)
	intruder := client.Create(factories.User)
	contact := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = owner.ID })
	entry := client.Create(factories.Entry, func(e *models.Entry) {
		e.UserID = owner.ID
		e.ContactID = contact.ID
	})

	client = client.ActingAs(&intruder)
	path := fmt.Sprintf("/api/v1/contacts/%d", contact.ID)

	client.GetJSON(path).AssertNotFound()
	client.GetJSON(path + "/entries").AssertNotFound()
	client.PutJSON(path, map[string]any{"name": "Hacked"}).AssertNotFound()
	client.DeleteJSON(path).AssertNotFound()
	client.DeleteJSON(fmt.Sprintf("/api/v1/entries/%d", entry.ID)).AssertNotFound()
	client.PostJSON("/api/v1/entries", map[string]any{
		"contact_id":   contact.ID,
		"type":         "gave",
		"amount_paise": 100,
		"entry_date":   "2026-12-01",
	}).AssertStatus(422).AssertJSONStructure(map[string]any{"errors": map[string]any{"contact_id": []any{}}})

	client.GetJSON("/api/v1/contacts").AssertOK().AssertJSONCount("data", 0)
	client.AssertDatabaseHas("contacts", map[string]any{"id": contact.ID, "name": contact.Name})
}

func TestEntriesAreValidated(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	contact := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = user.ID })

	client.ActingAs(&user).PostJSON("/api/v1/entries", map[string]any{
		"contact_id":   contact.ID,
		"type":         "stole",
		"amount_paise": 0,
	}).AssertStatus(422).AssertJSONStructure(map[string]any{
		"errors": map[string]any{"type": []any{}, "amount_paise": []any{}, "entry_date": []any{}},
	})
}

func TestEntriesCanBeEditedAndDeleted(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	contact := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = user.ID })
	entry := client.Create(factories.Entry, func(e *models.Entry) {
		e.UserID = user.ID
		e.ContactID = contact.ID
		e.Type = models.Gave
		e.AmountPaise = 1_000
	})
	client = client.ActingAs(&user)
	path := fmt.Sprintf("/api/v1/entries/%d", entry.ID)

	client.PutJSON(path, map[string]any{
		"contact_id":   contact.ID,
		"type":         "got",
		"amount_paise": 2_500,
		"entry_date":   "2026-12-02",
		"due_date":     "2026-12-20",
	}).AssertOK().AssertJSONPath("data.amount_paise", 2_500).AssertJSONPath("data.due_date", "2026-12-20")

	client.GetJSON(fmt.Sprintf("/api/v1/contacts/%d", contact.ID)).AssertJSONPath("data.balance_paise", -2_500)

	client.DeleteJSON(path).AssertNoContent()
	client.AssertDatabaseCount("entries", 0)
}

func TestDeletingAContactDeletesItsEntries(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)
	contact := client.Create(factories.Contact, func(c *models.Contact) { c.UserID = user.ID })
	client.Create(factories.Entry, func(e *models.Entry) {
		e.UserID = user.ID
		e.ContactID = contact.ID
	})

	client.ActingAs(&user).DeleteJSON(fmt.Sprintf("/api/v1/contacts/%d", contact.ID)).AssertNoContent()

	client.AssertDatabaseCount("contacts", 0)
	client.AssertDatabaseCount("entries", 0)
}
