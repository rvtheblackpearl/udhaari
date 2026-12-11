// Package groupexpenses lists, adds, edits and deletes a group's expenses.
package groupexpenses

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/handlers/groups"
	"app/models"
	"app/support/rules"
)

const maxAmount int64 = 10_000_000_000

type ExpenseForm struct {
	Description string               `json:"description"`
	AmountPaise int64                `json:"amount_paise"`
	ExpenseDate date.Date            `json:"expense_date"`
	Note        *string              `json:"note"`
	SplitType   string               `json:"split_type"`
	Payers      []actions.PayerInput `json:"payers"`
	Splits      []actions.SplitInput `json:"splits"`
}

func (f *ExpenseForm) Rules(r *web.Request) (validation.Rules, error) {
	today := date.Today(r)
	return validation.For(f,
		rule.Field(&f.Description, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(100)),
		rule.Field(&f.AmountPaise, rule.Required, rule.Between(int64(1), maxAmount)).Label("amount"),
		rule.Field(&f.ExpenseDate, rule.Required,
			rule.AfterOrEqual(rules.EarliestDate).Message("The date can't be before 2000."),
			rule.BeforeOrEqual(today.AddDays(1)).Message("The date can't be in the future.")).Label("date"),
		rule.Field(&f.Note, rules.PlainText, rule.Max(255)),
		rule.Field(&f.SplitType, rule.Required, rule.In(models.SplitEqual, models.SplitExact, models.SplitPercent, models.SplitShares)),
		rule.Field(&f.Payers, rule.Required, rule.Max(actions.MaxGroupMembers)),
		rule.Field(&f.Splits, rule.Required, rule.Max(actions.MaxGroupMembers)),
	), nil
}

// Index lists the group's expenses and settle-ups, newest first.
func Index(r *web.Request) *web.Response {
	group, _, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	expenses, err := model.Query[models.GroupExpense]().WhereEq("group_id", group.ID).WhereNull("deleted_at").
		OrderByDesc("expense_date").OrderByDesc("id").Limit(500).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := actions.SplitsOf(r, expenses); err != nil {
		return web.Fail(err)
	}
	settlements, err := model.Query[models.GroupSettlement]().WhereEq("group_id", group.ID).WhereNull("deleted_at").
		OrderByDesc("settled_on").OrderByDesc("id").Limit(500).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(map[string]any{"data": map[string]any{"expenses": expenses, "settlements": settlements}})
}

func Store(r *web.Request) *web.Response {
	return save(r, nil)
}

func Update(r *web.Request) *web.Response {
	group, _, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	expense, err := Find(r, group.ID, false)
	if err != nil {
		return web.Fail(err)
	}
	return save(r, &expense)
}

func save(r *web.Request, existing *models.GroupExpense) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	form, err := r.Validate[ExpenseForm]()
	if err != nil {
		return web.Fail(err)
	}
	members, err := actions.MembersOf(r, group.ID)
	if err != nil {
		return web.Fail(err)
	}
	splits, err := actions.BuildSplits(form.SplitType, form.AmountPaise, form.Payers, form.Splits, members)
	var splitErr *actions.SplitError
	if errors.As(err, &splitErr) {
		return web.Invalid("splits", splitErr.Message)
	}
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	expense := models.GroupExpense{}
	err = db.Transaction(r, func(ctx context.Context) error {
		values := db.Values{
			"description":  rules.Clean(form.Description),
			"amount_paise": form.AmountPaise,
			"expense_date": form.ExpenseDate,
			"note":         rules.CleanPtr(form.Note),
			"split_type":   form.SplitType,
			"updated_by":   user.ID,
		}
		if existing != nil {
			expense = *existing
			if err := model.Update(ctx, &expense, values); err != nil {
				return err
			}
		} else {
			expense = models.GroupExpense{
				GroupID: group.ID, Description: rules.Clean(form.Description), AmountPaise: form.AmountPaise,
				ExpenseDate: form.ExpenseDate, Note: rules.CleanPtr(form.Note), SplitType: form.SplitType,
				CreatedBy: &user.ID, UpdatedBy: &user.ID,
			}
			if err := model.Create(ctx, &expense); err != nil {
				return err
			}
		}
		if err := actions.SaveSplits(ctx, expense.ID, splits); err != nil {
			return err
		}
		verb := "added"
		if existing != nil {
			verb = "edited"
		}
		return actions.Log(ctx, user, group.ID, "expense_"+verb, &expense.ID,
			fmt.Sprintf("%s %s “%s” (%s)", me.Name, verb, expense.Description, actions.FormatPaise(expense.AmountPaise)))
	})
	if err != nil {
		return web.Fail(err)
	}

	list := []models.GroupExpense{expense}
	if err := actions.SplitsOf(r, list); err != nil {
		return web.Fail(err)
	}
	if existing != nil {
		return web.JSON(map[string]any{"data": list[0]})
	}
	return web.Created(map[string]any{"data": list[0]})
}

// Destroy deletes an expense. It can be restored from the activity feed.
func Destroy(r *web.Request) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	expense, err := Find(r, group.ID, false)
	if err != nil {
		return web.Fail(err)
	}
	if err := model.Update(r, &expense, db.Values{"deleted_at": date.Now(r)}); err != nil {
		return web.Fail(err)
	}
	_ = actions.Log(r, r.User[models.User](), group.ID, "expense_deleted", &expense.ID,
		fmt.Sprintf("%s deleted “%s” (%s)", me.Name, expense.Description, actions.FormatPaise(expense.AmountPaise)))
	return web.NoContent()
}

// Find loads the route's expense within the group; deleted ones only when asked.
func Find(r *web.Request, groupID int64, deleted bool) (models.GroupExpense, error) {
	id, err := r.PathInt("expense")
	if err != nil {
		return models.GroupExpense{}, err
	}
	q := model.Query[models.GroupExpense]().WhereEq("group_id", groupID).WhereEq("id", int64(id))
	if deleted {
		q = q.WhereNotNull("deleted_at")
	} else {
		q = q.WhereNull("deleted_at")
	}
	e, err := q.First(r)
	if db.IsNotFound(err) {
		return e, &web.Error{Status: http.StatusNotFound, Message: "Expense not found."}
	}
	return e, err
}
