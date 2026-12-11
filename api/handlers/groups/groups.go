// Package groups lists, creates, shows, updates and deletes shared groups.
package groups

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/support/rules"
)

// MemberInput is someone to invite: email required, name optional.
type MemberInput struct {
	Email string `json:"email" transform:"lowercase"`
	Name  string `json:"name"`
}

func (m *MemberInput) Rules() validation.Rules {
	return validation.For(m,
		rule.Field(&m.Email, rule.Required, rule.Email, rules.Email, rule.Max(255)),
		rule.Field(&m.Name, rules.PlainText, rule.Max(100)),
	)
}

type CreateForm struct {
	Name    string        `json:"name"`
	Emoji   *string       `json:"emoji"`
	Members []MemberInput `json:"members"`
}

func (f *CreateForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(60)),
		rule.Field(&f.Emoji, rule.Max(16)),
		rule.Field(&f.Members, rule.Max(actions.MaxGroupMembers-1)),
	)
}

type UpdateForm struct {
	Name          string  `json:"name"`
	Emoji         *string `json:"emoji"`
	SimplifyDebts bool    `json:"simplify_debts"`
}

func (f *UpdateForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rules.NotBlank, rules.PlainText, rule.Max(60)),
		rule.Field(&f.Emoji, rule.Max(16)),
	)
}

// Summary is one row of the Groups list.
type Summary struct {
	ID            int64   `json:"id"`
	Name          string  `json:"name"`
	Emoji         *string `json:"emoji"`
	MembersCount  int     `json:"members_count"`
	MyNetPaise    int64   `json:"my_net_paise"`
	SimplifyDebts bool    `json:"simplify_debts"`
}

func Index(r *web.Request) *web.Response {
	user := r.User[models.User]()
	if err := actions.ClaimInvites(r, user); err != nil {
		return web.Fail(err)
	}
	mine, err := model.Query[models.GroupMember]().WhereEq("user_id", user.ID).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	out := make([]Summary, 0, len(mine))
	for _, me := range mine {
		group, err := model.Find[models.Group](r, me.GroupID)
		if err != nil {
			return web.Fail(err)
		}
		count, err := model.Query[models.GroupMember]().WhereEq("group_id", group.ID).Count(r)
		if err != nil {
			return web.Fail(err)
		}
		b, err := actions.Balances(r, group)
		if err != nil {
			return web.Fail(err)
		}
		out = append(out, Summary{group.ID, group.Name, group.Emoji, count, b.Net[me.ID], group.SimplifyDebts})
	}
	return web.JSON(map[string]any{"data": out})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[CreateForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()

	var group models.Group
	err = db.Transaction(r, func(ctx context.Context) error {
		group = models.Group{Name: rules.Clean(form.Name), Emoji: rules.CleanPtr(form.Emoji), SimplifyDebts: true, CreatedBy: &user.ID}
		if err := model.Create(ctx, &group); err != nil {
			return err
		}
		owner := models.GroupMember{GroupID: group.ID, UserID: &user.ID, Email: strings.ToLower(user.Email), Name: user.Name, Role: models.RoleOwner}
		if err := model.Create(ctx, &owner); err != nil {
			return err
		}
		seen := map[string]bool{owner.Email: true}
		for _, m := range form.Members {
			m.Email = strings.ToLower(strings.TrimSpace(m.Email))
			if seen[m.Email] {
				continue
			}
			seen[m.Email] = true
			if _, err := actions.Invite(ctx, user, group, m.Email, rules.Clean(m.Name)); err != nil {
				return err
			}
		}
		return actions.Log(ctx, user, group.ID, "group_created", nil, fmt.Sprintf("%s created the group", user.Name))
	})
	if err != nil {
		return web.Fail(err)
	}

	detail, err := Detail(r, user, group.ID)
	if err != nil {
		return web.Fail(err)
	}
	return web.Created(map[string]any{"data": detail})
}

func Show(r *web.Request) *web.Response {
	id, err := r.PathInt("group")
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()
	if err := actions.ClaimInvites(r, user); err != nil {
		return web.Fail(err)
	}
	detail, err := Detail(r, user, int64(id))
	if err != nil {
		return Fail(err)
	}
	return web.JSON(map[string]any{"data": detail})
}

func Update(r *web.Request) *web.Response {
	group, me, err := Load(r)
	if err != nil {
		return Fail(err)
	}
	form, err := r.Validate[UpdateForm]()
	if err != nil {
		return web.Fail(err)
	}
	user := r.User[models.User]()
	if err := model.Update(r, &group, db.Values{"name": rules.Clean(form.Name), "emoji": rules.CleanPtr(form.Emoji), "simplify_debts": form.SimplifyDebts}); err != nil {
		return web.Fail(err)
	}
	_ = actions.Log(r, user, group.ID, "group_updated", nil, fmt.Sprintf("%s updated the group settings", me.Name))

	detail, err := Detail(r, user, group.ID)
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(map[string]any{"data": detail})
}

// Destroy deletes the group and everything in it. Only the owner may.
func Destroy(r *web.Request) *web.Response {
	group, me, err := Load(r)
	if err != nil {
		return Fail(err)
	}
	if me.Role != models.RoleOwner {
		return web.JSON(map[string]string{"message": "Only the person who created the group can delete it."}).WithStatus(http.StatusForbidden)
	}
	if err := model.Delete(r, &group); err != nil {
		return web.Fail(err)
	}
	return web.NoContent()
}

// Load finds the route's group, if the signed-in user is in it.
func Load(r *web.Request) (models.Group, models.GroupMember, error) {
	id, err := r.PathInt("group")
	if err != nil {
		return models.Group{}, models.GroupMember{}, err
	}
	return actions.Membership(r, r.User[models.User](), int64(id))
}

// Fail answers 404 for groups the user isn't in, so their existence isn't revealed.
func Fail(err error) *web.Response {
	if errors.Is(err, actions.ErrNotMember) {
		return web.Abort(http.StatusNotFound)
	}
	return web.Fail(err)
}

// MemberView is a member as the apps show them.
type MemberView struct {
	ID       int64   `json:"id"`
	Name     string  `json:"name"`
	Email    string  `json:"email"`
	Role     string  `json:"role"`
	Joined   bool    `json:"joined"`
	IsMe     bool    `json:"is_me"`
	NetPaise int64   `json:"net_paise"`
	UpiID    *string `json:"upi_id"`
}

// GroupDetail is everything the group screen needs.
type GroupDetail struct {
	ID              int64           `json:"id"`
	Name            string          `json:"name"`
	Emoji           *string         `json:"emoji"`
	SimplifyDebts   bool            `json:"simplify_debts"`
	MyMemberID      int64           `json:"my_member_id"`
	MyRole          string          `json:"my_role"`
	Members         []MemberView    `json:"members"`
	Debts           []actions.Debt  `json:"debts"`
	TotalSpentPaise int64           `json:"total_spent_paise"`
	MyShare         int64           `json:"my_share_paise"`
	MyNetPaise      int64           `json:"my_net_paise"`
}

// Detail builds the group screen for user.
func Detail(ctx context.Context, user *models.User, groupID int64) (GroupDetail, error) {
	group, me, err := actions.Membership(ctx, user, groupID)
	if err != nil {
		return GroupDetail{}, err
	}
	members, err := actions.MembersOf(ctx, group.ID)
	if err != nil {
		return GroupDetail{}, err
	}
	b, err := actions.Balances(ctx, group)
	if err != nil {
		return GroupDetail{}, err
	}

	// UPI IDs of members who have accounts, so others can pay them.
	upi := map[int64]*string{}
	for _, m := range members {
		if m.UserID != nil {
			if u, err := model.Find[models.User](ctx, *m.UserID); err == nil {
				upi[m.ID] = u.UpiID
			}
		}
	}

	d := GroupDetail{
		ID: group.ID, Name: group.Name, Emoji: group.Emoji, SimplifyDebts: group.SimplifyDebts,
		MyMemberID: me.ID, MyRole: me.Role, Debts: b.Debts, TotalSpentPaise: b.TotalSpent,
		MyShare: b.Owed[me.ID], MyNetPaise: b.Net[me.ID], Members: make([]MemberView, 0, len(members)),
	}
	if d.Debts == nil {
		d.Debts = []actions.Debt{}
	}
	for _, m := range members {
		d.Members = append(d.Members, MemberView{m.ID, m.Name, m.Email, m.Role, m.UserID != nil, m.ID == me.ID, b.Net[m.ID], upi[m.ID]})
	}
	return d, nil
}
