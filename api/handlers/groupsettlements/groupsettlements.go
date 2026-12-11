// Package groupsettlements records "settle up" payments between members.
package groupsettlements

import (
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

type SettlementForm struct {
	FromMemberID int64     `json:"from_member_id"`
	ToMemberID   int64     `json:"to_member_id"`
	AmountPaise  int64     `json:"amount_paise"`
	SettledOn    date.Date `json:"settled_on"`
	Note         *string   `json:"note"`
}

func (f *SettlementForm) Rules(r *web.Request) (validation.Rules, error) {
	today := date.Today(r)
	return validation.For(f,
		rule.Field(&f.FromMemberID, rule.Required).Label("who paid"),
		rule.Field(&f.ToMemberID, rule.Required, rule.Different(&f.FromMemberID).Message("Pick two different people.")).Label("who got paid"),
		rule.Field(&f.AmountPaise, rule.Required, rule.Between(int64(1), int64(10_000_000_000))).Label("amount"),
		rule.Field(&f.SettledOn, rule.Required,
			rule.AfterOrEqual(rules.EarliestDate).Message("The date can't be before 2000."),
			rule.BeforeOrEqual(today.AddDays(1)).Message("The date can't be in the future.")).Label("date"),
		rule.Field(&f.Note, rules.PlainText, rule.Max(255)),
	), nil
}

func Store(r *web.Request) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	form, err := r.Validate[SettlementForm]()
	if err != nil {
		return web.Fail(err)
	}
	members, err := actions.MembersOf(r, group.ID)
	if err != nil {
		return web.Fail(err)
	}
	names := map[int64]string{}
	for _, m := range members {
		names[m.ID] = m.Name
	}
	if names[form.FromMemberID] == "" || names[form.ToMemberID] == "" {
		return web.Invalid("from_member_id", "Both people must be in this group.")
	}
	user := r.User[models.User]()

	s := models.GroupSettlement{
		GroupID: group.ID, FromMemberID: form.FromMemberID, ToMemberID: form.ToMemberID,
		AmountPaise: form.AmountPaise, SettledOn: form.SettledOn, Note: rules.CleanPtr(form.Note), CreatedBy: &user.ID,
	}
	if err := model.Create(r, &s); err != nil {
		return web.Fail(err)
	}
	_ = actions.Log(r, user, group.ID, "settlement_added", &s.ID,
		fmt.Sprintf("%s recorded: %s paid %s %s", me.Name, names[s.FromMemberID], names[s.ToMemberID], actions.FormatPaise(s.AmountPaise)))
	return web.Created(map[string]any{"data": s})
}

func Destroy(r *web.Request) *web.Response {
	group, me, err := groups.Load(r)
	if err != nil {
		return groups.Fail(err)
	}
	id, err := r.PathInt("settlement")
	if err != nil {
		return web.Fail(err)
	}
	s, err := model.Query[models.GroupSettlement]().WhereEq("group_id", group.ID).WhereEq("id", int64(id)).WhereNull("deleted_at").First(r)
	if db.IsNotFound(err) {
		return web.Abort(http.StatusNotFound)
	}
	if err != nil {
		return web.Fail(err)
	}
	if err := model.Update(r, &s, db.Values{"deleted_at": date.Now(r)}); err != nil {
		return web.Fail(err)
	}
	_ = actions.Log(r, r.User[models.User](), group.ID, "settlement_deleted", &s.ID,
		fmt.Sprintf("%s deleted a payment of %s", me.Name, actions.FormatPaise(s.AmountPaise)))
	return web.NoContent()
}
