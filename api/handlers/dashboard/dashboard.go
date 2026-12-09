package dashboard

import (
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type Summary struct {
	ToGetPaise    int64          `json:"to_get_paise"`
	ToGivePaise   int64          `json:"to_give_paise"`
	NetPaise      int64          `json:"net_paise"`
	ContactsCount int            `json:"contacts_count"`
	Recent        []models.Entry `json:"recent"`
}

func Show(r *web.Request) *web.Response {
	user := r.User[models.User]()

	contacts, err := models.ContactsOf(user).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := actions.WithBalances(r, user, contacts); err != nil {
		return web.Fail(err)
	}

	recent, err := models.EntriesOf(user).
		OrderByDesc("entry_date").
		OrderByDesc("id").
		Limit(10).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	summary := Summary{ContactsCount: len(contacts), Recent: recent}
	names := make(map[int64]string, len(contacts))
	for _, c := range contacts {
		names[c.ID] = c.Name
		if c.BalancePaise > 0 {
			summary.ToGetPaise += c.BalancePaise
		} else {
			summary.ToGivePaise -= c.BalancePaise
		}
	}
	summary.NetPaise = summary.ToGetPaise - summary.ToGivePaise

	for i := range summary.Recent {
		summary.Recent[i].ContactName = names[summary.Recent[i].ContactID]
	}

	return web.JSON(map[string]any{"data": summary})
}
