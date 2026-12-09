package actions

import (
	"cmp"
	"context"
	"slices"

	"go.laravel.com/date"
	"go.laravel.com/db"

	"app/models"
)

type contactBalance struct {
	ContactID   int64
	Balance     int64
	LastEntryOn *date.Date
}

// WithBalances fills each contact's balance and last entry date from its entries in one query...
func WithBalances(ctx context.Context, user *models.User, contacts []models.Contact) error {
	rows, err := db.Table("entries").
		Select("contact_id").
		SelectRaw("cast(coalesce(sum(case when type = 'gave' then amount_paise else -amount_paise end), 0) as bigint) as balance").
		SelectRaw("max(entry_date) as last_entry_on").
		WhereEq("user_id", user.ID).
		GroupBy("contact_id").
		Get[contactBalance](ctx)
	if err != nil {
		return err
	}

	byContact := make(map[int64]contactBalance, len(rows))
	for _, row := range rows {
		byContact[row.ContactID] = row
	}

	for i := range contacts {
		row := byContact[contacts[i].ID]
		contacts[i].BalancePaise = row.Balance
		contacts[i].LastEntryOn = row.LastEntryOn
	}

	return nil
}

// SortByActivity puts the people with the most recent entries first, then the newest people...
func SortByActivity(contacts []models.Contact) {
	slices.SortStableFunc(contacts, func(a, b models.Contact) int {
		return cmp.Or(
			cmp.Compare(activity(b), activity(a)),
			cmp.Compare(b.ID, a.ID),
		)
	})
}

func activity(c models.Contact) string {
	if c.LastEntryOn != nil {
		return c.LastEntryOn.String()
	}

	return c.CreatedAt.Format("2006-01-02")
}
