// Package groupexpenserestores brings back a deleted group expense (undo).
package groupexpenserestores

import (
	"fmt"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/handlers/groupexpenses"
	"app/handlers/groups"
	"app/models"
)

func Store(r *web.Request) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	expense, err := groupexpenses.Find(r, group.ID, true)
	if err != nil {
		return web.Fail(err)
	}
	if err := model.Update(r, &expense, db.Values{"deleted_at": nil}); err != nil {
		return web.Fail(err)
	}
	_ = actions.Log(r, r.User[models.User](), group.ID, "expense_restored", &expense.ID,
		fmt.Sprintf("%s restored “%s” (%s)", me.Name, expense.Description, actions.FormatPaise(expense.AmountPaise)))

	list := []models.GroupExpense{expense}
	if err := actions.SplitsOf(r, list); err != nil {
		return web.Fail(err)
	}
	return web.JSON(map[string]any{"data": list[0]})
}
