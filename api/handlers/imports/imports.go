package imports

import (
	"errors"
	"fmt"
	"strings"

	"go.laravel.com/date"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/limits"
	"app/support/rules"
)

type ImportForm struct {
	Rows []ImportRowForm `json:"rows"`
}

type ImportRowForm struct {
	ContactID      *int64     `json:"contact_id"`
	NewContactName *string    `json:"new_contact_name"`
	Type           string     `json:"type"`
	AmountPaise    int64      `json:"amount_paise"`
	EntryDate      date.Date  `json:"entry_date"`
	DueDate        *date.Date `json:"due_date"`
	Note           *string    `json:"note"`
}

func (f *ImportForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Rows, rule.Required, rule.Max(actions.MaxImportRows)),
	)
}

func (i *ImportRowForm) Rules() validation.Rules {
	return validation.For(i,
		rule.Field(&i.NewContactName, rules.PlainText, rule.Max(100)).Label("name"),
		rule.Field(&i.Type, rule.Required, rule.In("gave", "got")),
		rule.Field(&i.AmountPaise, rule.Required, rule.Between(int64(1), int64(10_000_000_000))).Label("amount"),
		rule.Field(&i.EntryDate, rule.Required).Label("date"),
		rule.Field(&i.Note, rules.PlainText, rule.Max(255)),
	)
}

// Store saves the rows the user confirmed in the preview...
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[ImportForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	owned, err := models.ContactsOf(user).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	mine := make(map[int64]bool, len(owned))
	for _, c := range owned {
		mine[c.ID] = true
	}

	today := date.Today(r)
	var invalid validation.Errors
	rows := make([]actions.ImportEntry, 0, len(form.Rows))
	for i, row := range form.Rows {
		// Same date rules as a manual entry (see handlers/entries).
		if row.EntryDate.Before(rules.EarliestDate) {
			invalid.Add(fmt.Sprintf("rows.%d.entry_date", i), "The date can't be before 2000.")
		} else if row.EntryDate.After(today.AddDays(1)) {
			invalid.Add(fmt.Sprintf("rows.%d.entry_date", i), "The date can't be in the future.")
		}
		if row.DueDate != nil && (row.DueDate.Before(row.EntryDate) || row.DueDate.After(today.AddYears(10))) {
			invalid.Add(fmt.Sprintf("rows.%d.due_date", i), "The due date must be on or after the entry date.")
		}

		hasName := row.NewContactName != nil && strings.TrimSpace(*row.NewContactName) != ""
		switch {
		case row.ContactID != nil && !mine[*row.ContactID]:
			invalid.Add(fmt.Sprintf("rows.%d.contact_id", i), "Contact not found.")
		case row.ContactID == nil && !hasName:
			invalid.Add(fmt.Sprintf("rows.%d.contact_id", i), "Pick a person or enter a name.")
		}

		entry := actions.ImportEntry{
			ContactID:   row.ContactID,
			Type:        row.Type,
			AmountPaise: row.AmountPaise,
			EntryDate:   row.EntryDate,
			DueDate:     row.DueDate,
			Note:        rules.CleanPtr(row.Note),
		}
		if row.ContactID == nil {
			entry.NewContactName = rules.CleanPtr(row.NewContactName)
		}
		rows = append(rows, entry)
	}
	if len(invalid) > 0 {
		return web.InvalidErrors(invalid)
	}

	result, err := actions.CommitImport(r, user, rows)
	if errors.Is(err, limits.ErrTooMuchData) {
		return web.Invalid("rows", "This import would go over your account's limit of people or entries.")
	}
	if err != nil {
		return web.Fail(err)
	}

	return web.Created(map[string]any{"data": result})
}
